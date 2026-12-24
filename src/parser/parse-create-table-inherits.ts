import type { JsqlDatabaseShape, JsqlDataShape } from "../core/jsql-shapes.ts"
import type { JsqlDbGetData, JsqlDbReplaceData } from "../core/jsql-utils.ts"
import type { SqlTypeOf, SqlTypeShape } from "../core/sql-type-shape.ts"
import type { ErrorAt, ErrorUpTo, ParserMonad, PeekToken, SkipToken } from "../lexer/parser-monad.ts"
import type { TokenKey } from "../lexer/sql-lexer.ts"
import type { DbtyperErrorShape, FormatError, Errors, TokenPlace } from "../dbtyper-error.ts"
import type { ParseNameParts } from "./parse-qualified-name.ts"
import type { SkipFailedStatement } from "./skip-statement.ts"
import type { ParseTableTail, Unexpected, WithProp } from "./parse-create-table-partition.ts"

/**
 * PGT-73 (#458): `CREATE TABLE c (…) INHERITS (p[, q …])`, at `INHERITS`. The columns of `c` are those of each parent in
 * list order, then its own; a name met twice is one column, NOT NULL if any source is, with the first DEFAULT met
 * from the child, else from the parents. Only NOT NULL and DEFAULT carry over: no identity, primary key, unique or
 * foreign key. A merged column of two types is 3219. Parsed only on INHERITS, so other tables pay nothing.
 * The state keeps what parent ALTERs need (src/parser/parse-alter-table-inherits.ts): `children` on each parent (a
 * tuple of `schema.table`), `parents` (the same) and `inherited_columns` (the names it did not declare, a union) on
 * the child. RENAME TO and DROP TABLE keep the links in step (src/parser/inherits-links.ts, #463).
 */
export type ParseInherits<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Sch extends string,
	Tab extends string,
> =
	SkipToken<Tokens> extends infer R1 extends ParserMonad
		? PeekToken<R1> extends TokenKey<"(">
			? InheritsParent<SkipToken<R1>, Db, Sch, Tab, PeekToken<Tokens, "place">, NoColumns, []>
			: Unexpected<R1, Db>
		: never

type Cols = { columns: Record<string, SqlTypeShape>; facts: Record<string, unknown>; order: readonly string[] }
type NoColumns = { columns: {}; facts: {}; order: []; from: {} }
/** The columns so far; `from`: the table each column came from first (for the 3219 text). */
export type Acc = Cols & { from: Record<string, string> }

type ParentNameRow = {
	name: FormatError<Errors["EXPECTED_TABLE_NAME"], ["in INHERITS"]>
	afterDot: FormatError<Errors["EXPECTED_NAME_AFTER_DOT_IN_QUALIFIED_NAME"], []>
	ends: TokenKey<","> | TokenKey<")">
	plain: null
	qualified: null
	skip: true
	home: "default"
	changes: false
}

type InheritsParent<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Sch extends string,
	Tab extends string,
	At extends TokenPlace,
	A extends Acc,
	Ps extends readonly string[],
> =
	ParseNameParts<Tokens, Db, ParentNameRow> extends [
		infer R extends ParserMonad,
		infer E,
		infer PSch extends string,
		infer PTab extends string,
	]
		? E extends DbtyperErrorShape
			? [R, Db, E]
			: JsqlDbGetData<Db, PSch, PTab> extends infer P extends JsqlDataShape<"table">
				? AddColumns<A, Inherited<P>, Tab, PTab> extends infer A2
					? A2 extends Acc
						? PeekToken<R> extends TokenKey<",">
							? InheritsParent<SkipToken<R>, Db, Sch, Tab, At, A2, [...Ps, `${PSch}.${PTab}`]>
							: PeekToken<R> extends TokenKey<")">
								? InheritsChild<SkipToken<R>, Db, Sch, Tab, At, A2, [...Ps, `${PSch}.${PTab}`]>
								: Unexpected<R, Db>
						: SkipFailedStatement<
								R,
								Db,
								ErrorUpTo<A2 & DbtyperErrorShape, PeekToken<Tokens, "place">, PeekToken<R, "place">>
							>
					: never
				: SkipFailedStatement<
						R,
						Db,
						ErrorUpTo<
							FormatError<Errors["UNKNOWN_TABLE"], [PTab, "INHERITS"]>,
							PeekToken<Tokens, "place">,
							PeekToken<R, "place">
						>
					>
		: never

/** After `)`: the child's own columns go last, then the rest of the table tail. */
type InheritsChild<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Sch extends string,
	Tab extends string,
	At extends TokenPlace,
	A extends Acc,
	Ps extends readonly string[],
> =
	JsqlDbGetData<Db, Sch, Tab> extends infer C extends JsqlDataShape<"table">
		? AddColumns<A, Own<C>, Tab, Tab> extends infer M
			? M extends Acc
				? JsqlDbReplaceData<
						Db,
						Sch,
						Tab,
						WithProp<
							WithProp<
								WithProp<
									WithProp<WithProp<C, "columns", M["columns"]>, "column_facts", M["facts"]>,
									"order",
									M["order"]
								>,
								"inherited_columns",
								Exclude<keyof M["columns"], keyof C["columns"]>
							>,
							"parents",
							Ps
						>
					> extends infer Db1 extends JsqlDatabaseShape
					? AddChild<Db1, Ps, `${Sch}.${Tab}`> extends infer NewDb extends JsqlDatabaseShape
						? ParseTableTail<Tokens, NewDb, Sch, Tab>
						: never
					: never
				: SkipFailedStatement<Tokens, Db, ErrorAt<M & DbtyperErrorShape, At>>
			: never
		: never

/** Each parent of `Ps` lists `Child` among its `children`. */
type AddChild<Db extends JsqlDatabaseShape, Ps extends readonly string[], Child extends string> = Ps extends readonly [
	`${infer S}.${infer T}`,
	...infer Rest extends readonly string[],
]
	? JsqlDbGetData<Db, S, T> extends infer P extends JsqlDataShape<"table">
		? JsqlDbReplaceData<Db, S, T, WithProp<P, "children", [...ChildrenOf<P>, Child]>> extends infer D extends
				JsqlDatabaseShape
			? AddChild<D, Rest, Child>
			: never
		: AddChild<Db, Rest, Child>
	: Db

/** The INHERITS children of a table, a tuple of `schema.table`. */
export type ChildrenOf<P> = P extends { children: infer L extends readonly string[] } ? L : []

type FactsOf<T extends JsqlDataShape> = T["column_facts"] extends infer F extends Record<string, unknown> ? F : {}
type OrderOf<T extends JsqlDataShape> = T["order"] extends infer O extends readonly string[] ? O : []

export type Own<T extends JsqlDataShape<"table">> = { columns: T["columns"]; facts: FactsOf<T>; order: OrderOf<T> }

/** A parent's columns as the child gets them: an identity column is plain NOT NULL (no default, no identity). */
export type Inherited<T extends JsqlDataShape<"table">> = {
	columns: T["columns"]
	facts: {
		[K in keyof FactsOf<T>]: FactsOf<T>[K] extends { identity: true } ? { nullability: "not_null" } : FactsOf<T>[K]
	}
	order: OrderOf<T>
}

/**
 * `A` with the columns of `S` (named `Name`) added or merged, or 3219 for the first merged column of another type;
 * `Alter`: `S` is what the parent `Name` added by ALTER TABLE to its child `Tab`, and the text names that ALTER.
 */
export type AddColumns<A extends Acc, S extends Cols, Tab extends string, Name extends string, Alter = false> =
	FirstIn<S["order"], Clash<A["columns"], S["columns"]>> extends infer K extends string
		? [K] extends [never]
			? {
					columns: {
						[N in keyof A["columns"] | keyof S["columns"]]: MergedType<A["columns"], S["columns"], N>
					}
					facts: {
						[
							N in keyof A["columns"] | keyof S["columns"] as HasFact<
								Fact<A["facts"], S["facts"], N, A["columns"], S["columns"]>,
								N
							>
						]: Fact<A["facts"], S["facts"], N, A["columns"], S["columns"]>
					}
					order: [...A["order"], ...NewNames<S["order"], keyof A["columns"]>]
					from: {
						[N in keyof A["from"] | keyof S["columns"]]: N extends keyof A["from"] ? A["from"][N] : Name
					}
				}
			: FormatError<
					Errors["INHERITED_COLUMN_TYPE_CLASH"],
					Alter extends true
						? [
								`ALTER TABLE ${Name} ADD COLUMN ${K}`,
								`child table ${Tab} has ${K} of type ${A["columns"][K]["type"]}, not ${S["columns"][K]["type"]}`,
							]
						: [
								`CREATE TABLE ${Tab}`,
								`inherited column ${K} has type ${A["columns"][K]["type"]} in ${A["from"][K]} and ${S["columns"][K]["type"]} in ${Name}`,
							]
				>
		: never

/** The names both have with types that differ (type name or argument). */
type Clash<A extends Record<string, SqlTypeShape>, B extends Record<string, SqlTypeShape>> = {
	[K in keyof A & keyof B]: [A[K]["type"], A[K]["arg"]] extends [B[K]["type"], B[K]["arg"]]
		? [B[K]["type"], B[K]["arg"]] extends [A[K]["type"], A[K]["arg"]]
			? never
			: K
		: K
}[keyof A & keyof B]

type FirstIn<Order extends readonly string[], U> = Order extends readonly [
	infer H extends string,
	...infer R extends readonly string[],
]
	? H extends U
		? H
		: FirstIn<R, U>
	: never

type NewNames<Order extends readonly string[], Old, Acc extends readonly string[] = []> = Order extends readonly [
	infer H extends string,
	...infer R extends readonly string[],
]
	? NewNames<R, Old, H extends Old ? Acc : [...Acc, H]>
	: Acc

type Col<C, N> = N extends keyof C ? C[N] : never

/** NOT NULL if either source is. */
type MergedType<A, B, N> = [Col<A, N>] extends [never]
	? Col<B, N>
	: [Col<B, N>] extends [never]
		? Col<A, N>
		: Col<A, N> extends infer T extends SqlTypeShape
			? SqlTypeOf<
					T["type"],
					T["arg"],
					[T["nullable"], Col<B, N> extends { nullable: false } ? false : true] extends [true, true]
						? true
						: false
				>
			: never

/** The fact of a merged column, in the shapes of OneCol (parse-create-table-merge.ts), `never` when it has none. */
type Fact<FA, FB, N, CA, CB> = [Col<FA, N> | Col<FB, N>] extends [infer F]
	? FactShape<
			MergedType<CA, CB, N> extends { nullable: false }
				? true
				: F extends { nullability: "not_null" }
					? true
					: false,
			F extends { default: true } ? true : false,
			F extends { generated: true } ? true : false,
			F extends { identity: true } ? true : false
		>
	: never

type FactShape<Nn, D, G, I> = true extends I
	? { nullability: "not_null"; generated: true; identity: true }
	: true extends G
		? true extends Nn
			? { nullability: "not_null"; generated: true }
			: { generated: true }
		: true extends Nn
			? true extends D
				? { nullability: "not_null"; default: true }
				: { nullability: "not_null" }
			: true extends D
				? { default: true }
				: never

type HasFact<F, N> = [F] extends [never] ? never : N
