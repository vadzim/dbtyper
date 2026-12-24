import type { JsqlDatabaseShape, JsqlDataShape, JsqlSchemaShape } from "../core/jsql-shapes.ts"
import type { JsqlDbGetSchema } from "../core/jsql-utils.ts"
import type { JsqlSchemaSetsOrder } from "../core/jsql-sets.ts"
import type { LastOf } from "../core/type-utils.ts"
import type { FormatError, Errors } from "../dbtyper-error.ts"
import type { BuiltinSchemaName } from "./builtin-schema.ts"
import type { ScopeMap } from "./parser-scope.ts"
import type { EntryData } from "./parse-select-names.ts"

/**
 * Name hints of the error messages: a word one edit away from a known name (STMT-19's statement keywords, #311's
 * and SEL-9's table names, ERR-23's clause keywords, ERR-24's column names). Built on the error path only (P-12).
 */

/** One substitution, insertion, deletion or swap of two neighbours turns `A` into `B` (`A` itself does not count). */
type IsOneEdit<A extends string, B extends string> = A extends `${infer a}${infer ar}`
	? B extends `${infer b}${infer br}`
		? a extends b
			? IsOneEdit<ar, br>
			: ar extends br
				? true // substitution
				: ar extends B
					? true // A has an extra letter
					: A extends br
						? true // B has an extra letter
						: ar extends `${b}${infer ar2}`
							? br extends `${a}${infer br2}`
								? ar2 extends br2
									? true // swapped neighbours
									: false
								: false
							: false
		: A extends `${string}${infer Rest}`
			? Rest extends ""
				? true
				: false
			: false
	: B extends `${string}${infer Rest}`
		? Rest extends ""
			? true
			: false
		: false

/**
 * STMT-19, ERR-24: the first of `Candidates` one edit away from `Word`, case ignored ({@link IsOneEdit}), `never` when
 * none is. Words of 4+ letters only, so `go` does not become `do`; a word or candidate longer than 20 characters is
 * not compared (ERR-24: the search stays bounded on the error path, P-12).
 */
export type ClosestName<
	Word extends string,
	Candidates extends readonly string[],
> = Word extends `${infer _1}${infer _2}${infer _3}${infer _4}${string}`
	? AtMost20<Word> extends true
		? FirstNear<Lowercase<Word>, Candidates>
		: never
	: never

type FirstNear<Word extends string, Candidates extends readonly string[]> = Candidates extends readonly [
	infer Head extends string,
	...infer Tail extends readonly string[],
]
	? AtMost20<Head> extends true
		? IsOneEdit<Word, Lowercase<Head>> extends true
			? Head
			: FirstNear<Word, Tail>
		: FirstNear<Word, Tail>
	: never

/** The printable ASCII characters in code order: the order {@link AlphabeticallyFirst} compares them in. */
type WordChars = [
	" ",
	"!",
	'"',
	"#",
	"$",
	"%",
	"&",
	"'",
	"(",
	")",
	"*",
	"+",
	",",
	"-",
	".",
	"/",
	"0",
	"1",
	"2",
	"3",
	"4",
	"5",
	"6",
	"7",
	"8",
	"9",
	":",
	";",
	"<",
	"=",
	">",
	"?",
	"@",
	"A",
	"B",
	"C",
	"D",
	"E",
	"F",
	"G",
	"H",
	"I",
	"J",
	"K",
	"L",
	"M",
	"N",
	"O",
	"P",
	"Q",
	"R",
	"S",
	"T",
	"U",
	"V",
	"W",
	"X",
	"Y",
	"Z",
	"[",
	"\\",
	"]",
	"^",
	"_",
	"`",
	"a",
	"b",
	"c",
	"d",
	"e",
	"f",
	"g",
	"h",
	"i",
	"j",
	"k",
	"l",
	"m",
	"n",
	"o",
	"p",
	"q",
	"r",
	"s",
	"t",
	"u",
	"v",
	"w",
	"x",
	"y",
	"z",
	"{",
	"|",
	"}",
	"~",
]

/**
 * #400: the alphabetically first word of the union `U` (a prefix before a longer word), `never` for none. A fixed rule
 * for a tie between words one edit away (ERR-23, ERR-24), so no output depends on the order TypeScript lists a union
 * in. Compared by code unit (printable ASCII); a name with other characters in a tie gives any one of them.
 */
export type AlphabeticallyFirst<U extends string, Prefix extends string = ""> = [U] extends [never]
	? never
	: Prefix extends U
		? Prefix
		: FirstCharOf<U, Prefix, WordChars>

type FirstCharOf<U extends string, Prefix extends string, Chars extends readonly string[]> = Chars extends readonly [
	infer C extends string,
	...infer Rest extends readonly string[],
]
	? [Extract<U, `${Prefix}${C}${string}`>] extends [never]
		? FirstCharOf<U, Prefix, Rest>
		: AlphabeticallyFirst<U, `${Prefix}${C}`>
	: LastOf<U> & string

/** The names of the union `U` in alphabetical order ({@link AlphabeticallyFirst}): no order of TypeScript's is used. */
export type SortedNames<U extends string, Acc extends readonly string[] = []> = [U] extends [never]
	? Acc
	: AlphabeticallyFirst<U> extends infer F extends string
		? SortedNames<Exclude<U, F>, [...Acc, F]>
		: Acc

/** `S` has at most 20 characters (no 21st one). */
type AtMost20<S extends string> =
	S extends `${infer _1}${infer _2}${infer _3}${infer _4}${infer _5}${infer _6}${infer _7}${infer _8}${infer _9}${infer _10}${infer _11}${infer _12}${infer _13}${infer _14}${infer _15}${infer _16}${infer _17}${infer _18}${infer _19}${infer _20}${infer _21}${string}`
		? false
		: true

/** #311: the table and view names of schema `Sch` one edit away from `Tab` (words of 4+ letters, as STMT-19). */
type NearTableNames<
	Db extends JsqlDatabaseShape,
	Sch extends string,
	Tab extends string,
> = Tab extends `${infer _1}${infer _2}${infer _3}${infer _4}${string}`
	? JsqlDbGetSchema<Db, Sch> extends infer S extends JsqlSchemaShape
		? { [K in keyof S["sets"] & string]: IsOneEdit<Tab, K> extends true ? K : never }[keyof S["sets"] & string]
		: never
	: never

/**
 * SEL-9: of the names `N` (several tables one edit away), the one declared first in schema `Sch` (`sets_order`,
 * src/core/jsql-sets.ts); a schema that keeps no order (built by hand, read from a catalog) gives any one of them.
 */
type FirstDeclared<Db extends JsqlDatabaseShape, Sch extends string, N extends string> = FirstIn<
	JsqlSchemaSetsOrder<JsqlDbGetSchema<Db, Sch>>,
	N
>

type FirstIn<O extends readonly string[], N extends string> = O extends readonly [
	infer H extends string,
	...infer R extends readonly string[],
]
	? H extends N
		? H
		: FirstIn<R, N>
	: LastOf<N> & string

/**
 * #311: `Sch.Tab` names no relation. An unknown schema is 2207 (`Written`, the name as the message shows it); a known
 * one is an unknown table of that schema (2200), with a name one edit away suggested when there is one (2222).
 */
export type MissingQualifiedTableError<
	Db extends JsqlDatabaseShape,
	Sch extends string,
	Tab extends string,
	Ctx extends string,
	Written extends string = Sch,
> = [JsqlDbGetSchema<Db, Sch>] extends [null]
	? Sch extends BuiltinSchemaName<Db>
		? FormatError<Errors["UNKNOWN_TABLE"], [`${Sch}.${Tab}`, Ctx]> // PGT-68: an untyped view of a built-in schema
		: FormatError<Errors["UNKNOWN_SCHEMA_OR_TABLE"], [Written, Ctx]>
	: NearTableNames<Db, Sch, Tab> extends infer N extends string
		? [N] extends [never]
			? FormatError<Errors["UNKNOWN_TABLE"], [`${Sch}.${Tab}`, Ctx]>
			: FormatError<
					Errors["UNKNOWN_TABLE_DID_YOU_MEAN"],
					[`${Sch}.${Tab}`, Ctx, `${Sch}.${FirstDeclared<Db, Sch, N>}`]
				>
		: never

/**
 * SEL-9: `Tab`, written without a schema, names no relation: 2200, or 2222 when a table or view of the default schema
 * is one edit away (the message suggests it as written in the catalog).
 */
export type MissingTableError<Db extends JsqlDatabaseShape, Tab extends string, Ctx extends string> =
	NearTableNames<Db, Db["defaultSchema"], Tab> extends infer N extends string
		? [N] extends [never]
			? FormatError<Errors["UNKNOWN_TABLE"], [Tab, Ctx]>
			: FormatError<Errors["UNKNOWN_TABLE_DID_YOU_MEAN"], [Tab, Ctx, FirstDeclared<Db, Db["defaultSchema"], N>]>
		: never

/**
 * ERR-24: the column of the tables in scope one edit away from the unknown column `Col` (the first in declaration order;
 * {@link ClosestName}), `never` when none is. It looks at the first 50 names only. Read on the error path only: in
 * the text parsed again for the place of the error (`place-names`, src/core/error-statement.ts).
 */
export type NearColumnName<Db, Scope extends ScopeMap, Col extends string> = ClosestName<
	Col,
	ScopeColumnNames<Db, Scope, SortedNames<keyof Scope & string>>
>

/**
 * The first 50 column names of the FROM items of `Scope` (a CTE definition is no FROM item, DML-21), each item's in its
 * declared or output order.
 */
type ScopeColumnNames<
	Db,
	Scope extends ScopeMap,
	Keys extends readonly string[],
	Acc extends readonly string[] = [],
> = Keys extends readonly [infer K extends string, ...infer Rest extends readonly string[]]
	? Scope[K] extends { schema: "__cte__" }
		? ScopeColumnNames<Db, Scope, Rest, Acc>
		: AppendUpTo50<Acc, OrderedNames<EntryData<Db, Scope[K]>, Scope[K]["columns"]>> extends infer A extends
					readonly string[]
			? A["length"] extends 50
				? A
				: ScopeColumnNames<Db, Scope, Rest, A>
			: Acc
	: Acc

/** The names of `Columns` in the order `Data` keeps (SCHEMA-10, DML-20), else alphabetical (ERR-24, #400). */
type OrderedNames<Data, Columns> = Data extends { order: infer O extends readonly string[] }
	? string[] extends O
		? SortedNames<keyof Columns & string>
		: O
	: SortedNames<keyof Columns & string>

/** `Acc` and then `Names`, up to 50 names in all. */
type AppendUpTo50<Acc extends readonly string[], Names extends readonly string[]> = Acc["length"] extends 50
	? Acc
	: Names extends readonly [infer H extends string, ...infer R extends readonly string[]]
		? AppendUpTo50<[...Acc, H], R>
		: Acc

/**
 * ERR-24: error `E` about the unknown column `Col` of the one table `Tbl` (an INSERT column list, UPDATE SET) with
 * that table's column one edit away as its suggestion (`WithSuggestion`, src/dbtyper-error.ts). Built on the error
 * branch only.
 */
export type WithTableColumnSuggestion<E, Tbl extends JsqlDataShape, Col extends string> =
	ClosestName<Col, AppendUpTo50<[], OrderedNames<Tbl, Tbl["columns"]>>> extends infer N extends string
		? [N] extends [never]
			? E
			: E & { __sql_error_suggestion__: N }
		: E
