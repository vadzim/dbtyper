import type { JsqlDatabaseShape, JsqlDataShape } from "../core/jsql-shapes.ts"
import type { JsqlDbGetData, JsqlDbReplaceData } from "../core/jsql-utils.ts"
import type { JsqlTableReplaceColumnNullability, JsqlTableReplaceColumnDefault } from "../core/jsql-columns.ts"
import type { ErrorAt, ErrorUpTo, ParserMonad, PeekToken, SkipToken } from "../lexer/parser-monad.ts"
import type { AsIdent, TokenEot, TokenIdent, TokenKey } from "../lexer/sql-lexer.ts"
import type { DbtyperErrorShape, FormatError, Errors } from "../dbtyper-error.ts"
import type { DbDialectOnlyError } from "../core/dialect.ts"
import type { ParseNameParts } from "./parse-qualified-name.ts"
import type { SkipFailedStatement } from "./skip-statement.ts"
import type {
	IsWord,
	PartitionsOf,
	ParseTableTail,
	SkipGroup,
	Unexpected,
	WithProp,
	WithoutProp,
} from "./parse-create-table-partition.ts"

/**
 * PGT-49: `CREATE TABLE c PARTITION OF p …` (split from parse-create-table-partition.ts): the child takes the parent's
 * columns, its optional column list may set NOT NULL and DEFAULT, the bound is parsed and not checked, then the tail.
 */

/** The row of the parent's name after `PARTITION OF`. */
type ParentNameRow = {
	name: FormatError<Errors["EXPECTED_TABLE_NAME"], ["after PARTITION OF"]>
	afterDot: FormatError<Errors["EXPECTED_NAME_AFTER_DOT_IN_QUALIFIED_NAME"], []>
	ends: TokenKey<"("> | TokenIdent<"for"> | TokenKey<"default">
	plain: null
	qualified: null
	skip: true
	home: "default"
	changes: false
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
		? SkipToken<Tokens> extends infer R0 extends ParserMonad // ERR-18 (#393): `▶partition of◀`
			? SkipFailedStatement<R0, Db, ErrorAt<OnlyErr, PeekToken<Tokens, "place">, PeekToken<R0, "place">>>
			: never
		: SkipToken<Tokens> extends infer R1 extends ParserMonad
			? IsWord<PeekToken<R1>, "of"> extends true
				? SkipToken<R1> extends infer RName extends ParserMonad
					? ParseNameParts<RName, Db, ParentNameRow> extends [
							infer R extends ParserMonad,
							infer E,
							infer PSch extends string,
							infer PTab extends string,
						]
						? E extends DbtyperErrorShape
							? [R, Db, E]
							: JsqlDbGetData<Db, PSch, PTab> extends infer P extends JsqlDataShape<"table">
								? PartitionOfList<R, Db, Sch, Tab, PSch, PTab, PartitionChild<P, PSch, PTab, Tab>>
								: SkipFailedStatement<
										R,
										Db,
										ErrorUpTo<
											FormatError<Errors["UNKNOWN_TABLE"], [PTab, "PARTITION OF"]>,
											PeekToken<RName, "place">,
											PeekToken<R, "place">
										>
									>
						: never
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
			: SkipFailedStatement<
					Tokens,
					Db,
					ErrorAt<FormatError<Errors["UNKNOWN_COLUMN"], [C, "PARTITION OF"]>, PeekToken<Tokens, "place">>
				>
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
