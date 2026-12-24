import type { TokenText } from "./error-message-args.ts"
import type { JsqlDatabaseShape, JsqlDataShape } from "../core/jsql-shapes.ts"
import type { JsqlDbGetData, JsqlDbReplaceData } from "../core/jsql-utils.ts"
import type { OmitProp, ReplaceProp } from "../core/type-utils.ts"
import type { ErrorAt, ParserMonad, PeekToken, SkipToken } from "../lexer/parser-monad.ts"
import type { AsIdent, TokenEot, TokenIdent, TokenKey } from "../lexer/sql-lexer.ts"
import type { DbtyperErrorShape, FormatError, Errors } from "../dbtyper-error.ts"
import type { SkipBracketedUntil, SkipFailedStatement } from "./skip-statement.ts"
import type { DbDialectOnlyError } from "../core/dialect.ts"
import type { DialectConstruct } from "../core/dialect-constructs.ts"
import type { ParseInherits } from "./parse-create-table-inherits.ts"

/**
 * PGT-49, PGT-50: what follows a PostgreSQL CREATE TABLE's column list or `PARTITION OF` bounds: `PARTITION BY`,
 * `WITH (…)`, `WITHOUT OIDS`, `TABLESPACE name`, up to `;`. Partitions are table data facts: `partitions` (a tuple of
 * `schema.table` on the parent), `partition_of` (the parent) and `partition_key` (the key's columns, a union).
 * Every type here reads the token stream once per branch (the monad rules of `npm run monadcheck`).
 */

/** The token is the word `W`, whether the lexer made it a keyword or a name. */
export type IsWord<Tok, W extends string> = Tok extends TokenIdent<W> | TokenKey<W> ? true : false

export type Unexpected<Tokens extends ParserMonad, Db extends JsqlDatabaseShape> = SkipFailedStatement<
	Tokens,
	Db,
	FormatError<Errors["UNEXPECTED_TOKEN"], [TokenText<PeekToken<Tokens>>]>
>

/** At `(`: `[rest after the matching paren, null]`, or `[rest, error]`. */
export type SkipGroup<Tokens extends ParserMonad> =
	PeekToken<Tokens> extends TokenKey<"(">
		? SkipToken<Tokens> extends infer R1 extends ParserMonad
			? PeekToken<R1> extends TokenKey<")">
				? [R1, FormatError<Errors["EXPECTED_NAME"], []>] // PGT-50: `()` has no option
				: SkipBracketedUntil<R1, TokenKey<")">> extends [infer R2 extends ParserMonad, infer E]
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
			: IsWord<PeekToken<Tokens>, "inherits"> extends true
				? ParseInherits<Tokens, Db, Sch, Tab>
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
								: IsWord<PeekToken<R1>, "rowid"> extends true
									? DbDialectOnlyError<Db, "sqlite-without-rowid"> extends infer E extends
											DbtyperErrorShape
										? SkipFailedStatement<
												R1,
												Db,
												ErrorAt<E, PeekToken<Tokens, "place">, PeekToken<R1, "place">>
											> // ERR-18 (#393)
										: Unexpected<R1, Db>
									: Unexpected<R1, Db>
							: never
						: IsWord<PeekToken<Tokens>, "tablespace"> extends true
							? SkipToken<Tokens> extends infer R1 extends ParserMonad
								? AsIdent<PeekToken<R1>> extends TokenIdent<string>
									? ParseTableTail<SkipToken<R1>, Db, Sch, Tab>
									: Unexpected<R1, Db>
								: never
							: IsWord<PeekToken<Tokens>, "strict"> extends true
								? SqliteTableOption<Tokens, Db, "sqlite-strict">
								: SkipFailedStatement<
										SkipToken<Tokens>,
										Db,
										ErrorAt<
											FormatError<Errors["EXPECTED_SEMICOLON"], ["CREATE TABLE"]>,
											PeekToken<Tokens, "place">
										>
									>

/** PGT-38: SQLite's table options `STRICT` and `WITHOUT ROWID` after the column list of another chain. */
type SqliteTableOption<Tokens extends ParserMonad, Db extends JsqlDatabaseShape, Construct extends DialectConstruct> =
	DbDialectOnlyError<Db, Construct> extends infer E extends DbtyperErrorShape
		? SkipFailedStatement<Tokens, Db, ErrorAt<E, PeekToken<Tokens, "place">>> // ERR-18 (#393)
		: Unexpected<Tokens, Db>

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
					: SkipFailedStatement<
							R1,
							Db,
							ErrorAt<
								FormatError<Errors["UNKNOWN_COLUMN"], [C, "PARTITION BY"]>,
								PeekToken<Tokens, "place">
							>
						>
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
	SkipBracketedUntil<Tokens, TokenKey<"," | ")">, [], "collect"> extends [infer R extends ParserMonad, infer Names]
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

/** A table data with the property `K` set (the result is a table data again). */
export type WithProp<T extends JsqlDataShape, K extends string, V> =
	ReplaceProp<T, K, V> extends infer R extends JsqlDataShape ? R : never

/** A table data without the property `K`. */
export type WithoutProp<T extends JsqlDataShape, K extends string> =
	OmitProp<T, K> extends infer R extends JsqlDataShape ? R : never

/** The partitions of a table, a tuple of `schema.table`. */
export type PartitionsOf<P> = P extends { partitions: infer L extends readonly string[] } ? L : []
