import type { JsqlDatabaseShape, JsqlDataShape } from "../core/jsql-shapes.ts"
import type { JsqlDbGetData, JsqlDbReplaceData } from "../core/jsql-utils.ts"
import type { JsqlTableReplaceColumnNullability, JsqlTableReplaceColumnDefault } from "../core/jsql-columns.ts"
import type { OmitProp, ReplaceProp } from "../core/type-utils.ts"
import type { PeekToken, SkipToken, ParserMonad } from "../lexer/parser-monad.ts"
import type { AsIdent, TokenEot, TokenIdent, TokenKey } from "../lexer/sql-lexer.ts"
import type { DbtyperErrorShape, FormatError, Errors } from "../dbtyper-error.ts"
import type { DbDialectOnlyError } from "../core/dialect.ts"
import type { ParseNameParts } from "./parse-qualified-name.ts"
import type { SkipBracketedUntil, SkipFailedStatement } from "./skip-statement.ts"

/**
 * PGT-49, PGT-50: what follows a PostgreSQL CREATE TABLE's column list or `PARTITION OF` bounds: `PARTITION BY`,
 * `WITH (…)`, `WITHOUT OIDS`, `TABLESPACE name`, up to `;`. Partitions are table data facts: `partitions` (a tuple of
 * `schema.table` on the parent), `partition_of` (the parent) and `partition_key` (the key's columns, a union).
 * Every type here reads the token stream once per branch (the monad rules of `npm run monadcheck`).
 */

/** The token is the word `W`, whether the lexer made it a keyword or a name. */
type IsWord<Tok, W extends string> = Tok extends TokenIdent<W> | TokenKey<W> ? true : false

type TokenText<Tok> = Tok extends { value: infer V extends string } ? V : "end of text"

type Unexpected<Tokens extends ParserMonad, Db extends JsqlDatabaseShape> = SkipFailedStatement<
	Tokens,
	Db,
	FormatError<Errors["UNEXPECTED_TOKEN"], [TokenText<PeekToken<Tokens>>]>
>

/** At `(`: `[rest after the matching paren, null]`, or `[rest, error]`. */
type SkipGroup<Tokens extends ParserMonad> =
	PeekToken<Tokens> extends TokenKey<"(">
		? SkipToken<Tokens> extends infer R1 extends ParserMonad
			? SkipBracketedUntil<R1, TokenKey<")">> extends [infer R2 extends ParserMonad, infer E]
				? E extends DbtyperErrorShape
					? [R2, E]
					: [SkipToken<R2>, null]
				: never
			: never
		: [Tokens, FormatError<Errors["UNEXPECTED_TOKEN"], [TokenText<PeekToken<Tokens>>]>]

/** After a skipped group of the table tail. */
type AfterTailGroup<
	Tokens extends ParserMonad,
	E,
	Db extends JsqlDatabaseShape,
	Sch extends string,
	Tab extends string,
> = E extends DbtyperErrorShape ? SkipFailedStatement<Tokens, Db, E> : ParseTableTail<Tokens, Db, Sch, Tab>

export type ParseTableTail<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Sch extends string,
	Tab extends string,
> =
	PeekToken<Tokens> extends TokenKey<";"> | TokenEot
		? [SkipToken<Tokens>, Db, null]
		: PeekToken<Tokens> extends TokenKey<"partition">
			? ParsePartitionBy<SkipToken<Tokens>, Db, Sch, Tab>
			: IsWord<PeekToken<Tokens>, "with"> extends true
				? SkipToken<Tokens> extends infer R1 extends ParserMonad
					? SkipGroup<R1> extends [infer R2 extends ParserMonad, infer E]
						? AfterTailGroup<R2, E, Db, Sch, Tab>
						: never
					: never
				: IsWord<PeekToken<Tokens>, "without"> extends true
					? SkipToken<Tokens> extends infer R1 extends ParserMonad
						? IsWord<PeekToken<R1>, "oids"> extends true
							? ParseTableTail<SkipToken<R1>, Db, Sch, Tab>
							: Unexpected<R1, Db>
						: never
					: IsWord<PeekToken<Tokens>, "tablespace"> extends true
						? SkipToken<Tokens> extends infer R1 extends ParserMonad
							? AsIdent<PeekToken<R1>> extends TokenIdent<string>
								? ParseTableTail<SkipToken<R1>, Db, Sch, Tab>
								: Unexpected<R1, Db>
							: never
						: SkipFailedStatement<
								SkipToken<Tokens>,
								Db,
								FormatError<Errors["EXPECTED_SEMICOLON"], ["CREATE TABLE"]>
							>

/** After `PARTITION`: `BY {RANGE | LIST | HASH} (key, …)`. */
type ParsePartitionBy<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Sch extends string,
	Tab extends string,
> =
	PeekToken<Tokens> extends TokenKey<"by">
		? SkipToken<Tokens> extends infer R1 extends ParserMonad
			? PeekToken<R1> extends TokenIdent<"range" | "list" | "hash">
				? SkipToken<R1> extends infer R2 extends ParserMonad
					? PeekToken<R2> extends TokenKey<"(">
						? JsqlDbGetData<Db, Sch, Tab> extends infer Data extends JsqlDataShape<"table">
							? PartitionKeyItems<SkipToken<R2>, Db, Sch, Tab, Data, never>
							: never
						: Unexpected<R2, Db>
					: never
				: Unexpected<R1, Db>
			: never
		: Unexpected<Tokens, Db>

/** One key item: a column (maybe with COLLATE and an operator class), a function call or a parenthesized expression. */
type PartitionKeyItems<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Sch extends string,
	Tab extends string,
	Data extends JsqlDataShape<"table">,
	Cols extends string,
> =
	AsIdent<PeekToken<Tokens>> extends TokenIdent<infer C extends string>
		? SkipToken<Tokens> extends infer R1 extends ParserMonad
			? PeekToken<R1> extends TokenKey<"(">
				? PartitionKeyExpression<R1, Db, Sch, Tab, Data, Cols>
				: C extends keyof Data["columns"]
					? SkipBracketedUntil<R1, TokenKey<"," | ")">> extends [infer R2 extends ParserMonad, infer E]
						? AfterKeyItem<R2, E extends DbtyperErrorShape ? E : null, Db, Sch, Tab, Data, Cols | C>
						: never
					: SkipFailedStatement<R1, Db, FormatError<Errors["UNKNOWN_COLUMN"], [C, "PARTITION BY"]>>
			: never
		: PartitionKeyExpression<Tokens, Db, Sch, Tab, Data, Cols>

type PartitionKeyExpression<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Sch extends string,
	Tab extends string,
	Data extends JsqlDataShape<"table">,
	Cols extends string,
> =
	SkipBracketedUntil<Tokens, TokenKey<"," | ")">, [], true> extends [infer R extends ParserMonad, infer Names]
		? Names extends { names: infer N extends string }
			? AfterKeyItem<R, null, Db, Sch, Tab, Data, Cols | Extract<N, keyof Data["columns"]>>
			: AfterKeyItem<R, Names extends DbtyperErrorShape ? Names : null, Db, Sch, Tab, Data, Cols>
		: never

type AfterKeyItem<
	Tokens extends ParserMonad,
	E,
	Db extends JsqlDatabaseShape,
	Sch extends string,
	Tab extends string,
	Data extends JsqlDataShape<"table">,
	Cols extends string,
> = E extends DbtyperErrorShape
	? SkipFailedStatement<Tokens, Db, E>
	: PeekToken<Tokens> extends TokenKey<",">
		? PartitionKeyItems<SkipToken<Tokens>, Db, Sch, Tab, Data, Cols>
		: JsqlDbReplaceData<Db, Sch, Tab, WithProp<Data, "partition_key", Cols>> extends infer NewDb extends
					JsqlDatabaseShape
			? ParseTableTail<SkipToken<Tokens>, NewDb, Sch, Tab>
			: never

/** The row of the parent's name after `PARTITION OF`. */
type ParentNameRow = {
	name: FormatError<Errors["EXPECTED_TABLE_NAME"], ["after PARTITION OF"]>
	afterDot: FormatError<Errors["EXPECTED_NAME_AFTER_DOT_IN_QUALIFIED_NAME"], []>
	ends: TokenKey<"("> | TokenIdent<"for"> | TokenKey<"default">
	plain: null
	qualified: null
	skip: true
	home: "default"
}

/**
 * `CREATE TABLE c PARTITION OF p …`, at `PARTITION` (PGT-49): the table `c` has the columns of `p`; the optional list
 * may set NOT NULL and DEFAULT of one of them. SQLite: 1900 (SQLT-53).
 */
export type ParseCreatePartitionOf<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Sch extends string,
	Tab extends string,
> =
	DbDialectOnlyError<Db, "pg-partition"> extends infer OnlyErr extends DbtyperErrorShape
		? SkipFailedStatement<Tokens, Db, OnlyErr>
		: SkipToken<Tokens> extends infer R1 extends ParserMonad
			? IsWord<PeekToken<R1>, "of"> extends true
				? ParseNameParts<SkipToken<R1>, Db, ParentNameRow> extends [
						infer R extends ParserMonad,
						infer E,
						infer PSch extends string,
						infer PTab extends string,
					]
					? E extends DbtyperErrorShape
						? [R, Db, E]
						: JsqlDbGetData<Db, PSch, PTab> extends infer P extends JsqlDataShape<"table">
							? PartitionOfList<R, Db, Sch, Tab, PSch, PTab, PartitionChild<P, PSch, PTab, Tab>>
							: SkipFailedStatement<R, Db, FormatError<Errors["UNKNOWN_TABLE"], [PTab, "PARTITION OF"]>>
					: never
				: Unexpected<R1, Db>
			: never

/** The columns, defaults and key-less state of the parent, as the child starts. */
type PartitionChild<P extends JsqlDataShape<"table">, PSch extends string, PTab extends string, Tab extends string> =
	WithProp<
		WithoutProp<WithoutProp<WithoutProp<P, "partitions">, "partition_key">, "indexes">,
		"partition_of",
		`${PSch}.${PTab}`
	> extends infer C extends JsqlDataShape<"table">
		? C extends { primary_key: { columns: infer Pk extends string } }
			? WithProp<C, "primary_key", { columns: Pk; name: `${Tab}_pkey` }>
			: C
		: never

type PartitionOfList<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Sch extends string,
	Tab extends string,
	PSch extends string,
	PTab extends string,
	Child extends JsqlDataShape<"table">,
> =
	PeekToken<Tokens> extends TokenKey<"(">
		? PartitionOverrides<SkipToken<Tokens>, Db, Sch, Tab, PSch, PTab, Child>
		: PartitionBound<Tokens, Db, Sch, Tab, PSch, PTab, Child>

/** `(col [WITH OPTIONS] [NOT NULL] [DEFAULT …], …)`: constraints are read and ignored. */
type PartitionOverrides<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Sch extends string,
	Tab extends string,
	PSch extends string,
	PTab extends string,
	Child extends JsqlDataShape<"table">,
> =
	AsIdent<PeekToken<Tokens>> extends TokenIdent<infer C extends string>
		? C extends keyof Child["columns"]
			? SkipToken<Tokens> extends infer R1 extends ParserMonad
				? ScanElement<R1, false, false> extends [
						infer R extends ParserMonad,
						infer Nn extends boolean,
						infer Def extends boolean,
						infer E,
					]
					? E extends DbtyperErrorShape
						? SkipFailedStatement<R, Db, E>
						: AfterOverride<R, Db, Sch, Tab, PSch, PTab, Overridden<Child, C, Nn, Def>>
					: never
				: never
			: SkipFailedStatement<Tokens, Db, FormatError<Errors["UNKNOWN_COLUMN"], [C, "PARTITION OF"]>>
		: PeekToken<Tokens> extends TokenKey<")">
			? AfterOverride<Tokens, Db, Sch, Tab, PSch, PTab, Child>
			: PeekToken<Tokens> extends TokenKey<"constraint" | "primary" | "unique" | "check" | "foreign">
				? ScanElement<SkipToken<Tokens>, false, false> extends [
						infer R extends ParserMonad,
						boolean,
						boolean,
						infer E,
					]
					? E extends DbtyperErrorShape
						? SkipFailedStatement<R, Db, E>
						: AfterOverride<R, Db, Sch, Tab, PSch, PTab, Child>
					: never
				: Unexpected<Tokens, Db>

/** The child with `NOT NULL` and `DEFAULT` of the column `C` as the list says. */
type Overridden<Child extends JsqlDataShape<"table">, C extends string, Nn extends boolean, Def extends boolean> = (
	Nn extends true ? JsqlTableReplaceColumnNullability<Child, C, "not_null"> : Child
) extends infer T1 extends JsqlDataShape<"table">
	? Def extends true
		? JsqlTableReplaceColumnDefault<T1, C, true> extends infer T2 extends JsqlDataShape<"table">
			? T2
			: never
		: T1
	: never

type AfterOverride<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Sch extends string,
	Tab extends string,
	PSch extends string,
	PTab extends string,
	Child extends JsqlDataShape<"table">,
> =
	PeekToken<Tokens> extends TokenKey<",">
		? PartitionOverrides<SkipToken<Tokens>, Db, Sch, Tab, PSch, PTab, Child>
		: PeekToken<Tokens> extends TokenKey<")">
			? PartitionBound<SkipToken<Tokens>, Db, Sch, Tab, PSch, PTab, Child>
			: Unexpected<Tokens, Db>

/** One list element up to its `,` or `)`: `[rest, notNull, hasDefault, error | null]`. */
type ScanElement<Tokens extends ParserMonad, Nn extends boolean, Def extends boolean> =
	PeekToken<Tokens> extends TokenKey<"," | ")"> | TokenEot
		? [Tokens, Nn, Def, null]
		: PeekToken<Tokens> extends TokenKey<"(">
			? SkipGroup<Tokens> extends [infer R extends ParserMonad, infer E]
				? E extends DbtyperErrorShape
					? [R, Nn, Def, E]
					: ScanElement<R, Nn, Def>
				: never
			: PeekToken<Tokens> extends TokenKey<"not">
				? SkipToken<Tokens> extends infer R1 extends ParserMonad
					? PeekToken<R1> extends TokenKey<"null">
						? ScanElement<SkipToken<R1>, true, Def>
						: ScanElement<R1, Nn, Def>
					: never
				: PeekToken<Tokens> extends TokenKey<"default">
					? ScanElement<SkipToken<Tokens>, Nn, true>
					: ScanElement<SkipToken<Tokens>, Nn, Def>

/** `FOR VALUES {IN (…) | FROM (…) TO (…) | WITH (…)} | DEFAULT`: parsed, not checked against the key. */
type PartitionBound<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Sch extends string,
	Tab extends string,
	PSch extends string,
	PTab extends string,
	Child extends JsqlDataShape<"table">,
> =
	PeekToken<Tokens> extends TokenKey<"default">
		? Registered<SkipToken<Tokens>, Db, Sch, Tab, PSch, PTab, Child>
		: IsWord<PeekToken<Tokens>, "for"> extends true
			? SkipToken<Tokens> extends infer R1 extends ParserMonad
				? PeekToken<R1> extends TokenKey<"values">
					? BoundKind<SkipToken<R1>, Db, Sch, Tab, PSch, PTab, Child>
					: Unexpected<R1, Db>
				: never
			: Unexpected<Tokens, Db>

type BoundKind<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Sch extends string,
	Tab extends string,
	PSch extends string,
	PTab extends string,
	Child extends JsqlDataShape<"table">,
> =
	PeekToken<Tokens> extends TokenKey<"in">
		? SkipToken<Tokens> extends infer R1 extends ParserMonad
			? SkipGroup<R1> extends [infer R2 extends ParserMonad, infer E]
				? AfterBound<R2, E, Db, Sch, Tab, PSch, PTab, Child>
				: never
			: never
		: IsWord<PeekToken<Tokens>, "with"> extends true
			? SkipToken<Tokens> extends infer R1 extends ParserMonad
				? SkipGroup<R1> extends [infer R2 extends ParserMonad, infer E]
					? AfterBound<R2, E, Db, Sch, Tab, PSch, PTab, Child>
					: never
				: never
			: PeekToken<Tokens> extends TokenKey<"from">
				? SkipToken<Tokens> extends infer R1 extends ParserMonad
					? SkipGroup<R1> extends [infer R2 extends ParserMonad, infer E]
						? E extends DbtyperErrorShape
							? SkipFailedStatement<R2, Db, E>
							: PeekToken<R2> extends TokenKey<"to">
								? SkipToken<R2> extends infer R3 extends ParserMonad
									? SkipGroup<R3> extends [infer R4 extends ParserMonad, infer E2]
										? AfterBound<R4, E2, Db, Sch, Tab, PSch, PTab, Child>
										: never
									: never
								: Unexpected<R2, Db>
						: never
					: never
				: Unexpected<Tokens, Db>

type AfterBound<
	Tokens extends ParserMonad,
	E,
	Db extends JsqlDatabaseShape,
	Sch extends string,
	Tab extends string,
	PSch extends string,
	PTab extends string,
	Child extends JsqlDataShape<"table">,
> = E extends DbtyperErrorShape
	? SkipFailedStatement<Tokens, Db, E>
	: Registered<Tokens, Db, Sch, Tab, PSch, PTab, Child>

/** The child is a table now and the parent lists it; then the tail (`PARTITION BY`, `WITH`, `TABLESPACE`). */
type Registered<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Sch extends string,
	Tab extends string,
	PSch extends string,
	PTab extends string,
	Child extends JsqlDataShape<"table">,
> =
	JsqlDbReplaceData<Db, Sch, Tab, Child> extends infer D1 extends JsqlDatabaseShape
		? JsqlDbGetData<D1, PSch, PTab> extends infer P extends JsqlDataShape<"table">
			? JsqlDbReplaceData<
					D1,
					PSch,
					PTab,
					WithProp<P, "partitions", [...PartitionsOf<P>, `${Sch}.${Tab}`]>
				> extends infer D2 extends JsqlDatabaseShape
				? ParseTableTail<Tokens, D2, Sch, Tab>
				: never
			: never
		: never

/** A table data with the property `K` set (the result is a table data again). */
export type WithProp<T extends JsqlDataShape, K extends string, V> =
	ReplaceProp<T, K, V> extends infer R extends JsqlDataShape ? R : never

/** A table data without the property `K`. */
export type WithoutProp<T extends JsqlDataShape, K extends string> =
	OmitProp<T, K> extends infer R extends JsqlDataShape ? R : never

/** The partitions of a table, a tuple of `schema.table`. */
export type PartitionsOf<P> = P extends { partitions: infer L extends readonly string[] } ? L : []
