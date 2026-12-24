/**
 * LIM-1, LIM-4, LIM-16, LIM-9, LIM-10: the size limits of one `query` / `stream` / `apply` text, checked before any
 * statement is parsed, so that the limit error itself never hits TS2589 (a 10,000-token statement stops the walk at its
 * 1,001st token). The check reads only the text (no schema, no parameters): one instantiation per text, shared by every
 * parameter round.
 *
 * A text that cannot pass a limit costs two string tests (ERR-21): it has at most 1,000 characters (fewer cannot hold
 * 1,001 tokens or 401 CREATE TABLE statements) and fewer than six `select`s (fewer cannot nest 9 query levels or 5
 * scalar subqueries). Otherwise the text is cut at each `;` ({@link ScanBatch}), and only a statement that can pass a
 * limit itself (more than 1,000 characters, or six `select`s) has its tokens walked ({@link WalkStatement}); a CREATE
 * TABLE is told by its first words. A `;` inside a string or a comment cuts a statement in two: its parts are checked
 * as statements, so a limit is never reported where there is none (a statement over a limit with such a `;` may be
 * missed, and is then parsed as it is).
 *
 * Query nesting (LIM-4) is read from the brackets: a `(` followed by SELECT, WITH or VALUES opens a query level (a
 * subquery in FROM or WHERE, a CTE body); one opened in the select list of the query around it (between its SELECT and
 * its FROM) is a scalar subquery of the select list. The outermost query is level 1.
 */
import type { CreateParserMonad, ErrorAt, ParserMonad, PeekToken, SkipToken } from "../lexer/parser-monad.ts"
import type { TokenEot, TokenIdent, TokenKey } from "../lexer/sql-lexer.ts"
import type { DbtyperErrorShape, Errors, FormatError, TokenPlace } from "../dbtyper-error.ts"
import type { Inc } from "../core/type-utils.ts"
import type { LongerThan1000 } from "../core/text-measure.ts"

/** LIM-1: tokens per statement, read in 8 batches of {@link BatchTokens}. */
type MaxTokens = 1000
/** LIM-4: query levels, the outermost included, and scalar subqueries of a select list nested in each other. */
type MaxQueryLevels = 8
type MaxScalarLevels = 4
/** The query levels inside the outermost one: the 9th level is the 8th `(SELECT`. */
type InnerQueryLevels = 7
/** LIM-16: CREATE TABLE statements per script, counted in rounds of 200 (`Inc<199>` is `number`). */
type MaxCreateTables = 400
type CreateRounds = 2

/**
 * TLVL-4: the most tokens or statements one batch reads (below 200, the range of `Inc`), so that no tail-recursive
 * loop passes TypeScript's 1000 steps (TS2589). `BatchTokens * (BatchesBeforeLast + 1)` is {@link MaxTokens}.
 */
type BatchTokens = 125
type BatchStatements = 150

/**
 * ERR-28: the untyped call a remedy names. The parser does not know the call it runs for, so it names `queryUntyped`;
 * the error of `stream` and `apply` names theirs ({@link ForUntypedCall}).
 */
type UntypedCall = "queryUntyped"

/** The codes whose remedy names the untyped call (LIM-9, ERR-28). */
type UntypedRemedyCodes = 5500 | 5502

/** ERR-28: `E` naming `Call` instead of the parser's `queryUntyped` in its remedy (5500, 5502). Error path only. */
export type ForUntypedCall<E, Call extends string> = E extends {
	__sql_parser_error_code__: UntypedRemedyCodes
	__sql_parser_error__: `${infer Head}${UntypedCall}`
}
	? { [K in keyof E]: K extends "__sql_parser_error__" ? `${Head}${Call}` : E[K] }
	: E

/** The untyped call of `query` (and the sync `querySync`) or `apply`, by its driver config. */
export type UntypedCallOf<Config> = Config extends { forQuery: false } ? "applyUntyped" : UntypedCall

type TooManyTokens = FormatError<Errors["STATEMENT_TOO_MANY_TOKENS"], [`${MaxTokens}`, UntypedCall]>
type NestedTooDeep = FormatError<
	Errors["QUERY_NESTED_TOO_DEEP"],
	[`${MaxQueryLevels}`, `${MaxScalarLevels}`, UntypedCall]
>
type TooManyCreateTables = FormatError<Errors["SCRIPT_TOO_MANY_CREATE_TABLES"], [`${MaxCreateTables}`]>

/** LIM-5: columns per table, checked where a column is added (CREATE TABLE, ALTER TABLE ADD COLUMN). */
export type MaxTableColumns = 150

export type TooManyColumns = FormatError<Errors["TABLE_TOO_MANY_COLUMNS"], [`${MaxTableColumns}`]>

/** The first limit error of `Text`, placed at its token, or `null` (LIM-9). */
export type StatementLimitError<Text extends string, Syntax extends string> =
	LongerThan1000<Text> extends true
		? ScanScript<Text, Syntax, SixSelects<Text>>
		: SixSelects<Text> extends true
			? ScanScript<Text, Syntax, true>
			: null

type SixSelects<Text extends string> =
	Lowercase<Text> extends `${string}select${string}select${string}select${string}select${string}select${string}select${string}`
		? true
		: false

/** {@link ScanBatch} after {@link ScanBatch}; `Selects`: the whole text has six `select`s. */
type ScanScript<
	Text extends string,
	Syntax extends string,
	Selects extends boolean,
	Creates extends number = 0,
	Rounds extends readonly unknown[] = [],
> =
	ScanBatch<Text, Syntax, Selects, Creates, Rounds> extends [
		infer Rest extends string,
		infer C extends number,
		infer R extends readonly unknown[],
		infer Status,
	]
		? Status extends "more"
			? ScanScript<Rest, Syntax, Selects, C, R>
			: Status
		: never

/** At most {@link BatchStatements} statements of `Text`: `[rest, creates, rounds, "more" | null | error]`. */
type ScanBatch<
	Text extends string,
	Syntax extends string,
	Selects extends boolean,
	Creates extends number,
	Rounds extends readonly unknown[],
	Steps extends number = 0,
> = Steps extends BatchStatements
	? [Text, Creates, Rounds, "more"]
	: Text extends `${infer Stmt};${infer After}`
		? StatementError<Stmt, Text, Syntax, Selects, Creates, Rounds> extends infer E
			? E extends [infer C extends number, infer R extends readonly unknown[]]
				? ScanBatch<After, Syntax, Selects, C, R, Inc<Steps>>
				: [Text, Creates, Rounds, E]
			: never
		: StatementError<Text, Text, Syntax, Selects, Creates, Rounds> extends infer E
			? E extends readonly unknown[]
				? [Text, Creates, Rounds, null]
				: [Text, Creates, Rounds, E]
			: never

/**
 * The limit error of the statement `Stmt` that starts `Text`, or `[creates, rounds]` with it counted. Its tokens are
 * walked only when it can pass LIM-1 or LIM-4 itself.
 */
type StatementError<
	Stmt extends string,
	Text extends string,
	Syntax extends string,
	Selects extends boolean,
	Creates extends number,
	Rounds extends readonly unknown[],
> = (
	LongerThan1000<Stmt> extends true
		? WalkStatementOf<Text, Syntax>
		: Selects extends true
			? SixSelects<Stmt> extends true
				? WalkStatementOf<Text, Syntax>
				: null
			: null
) extends infer E extends DbtyperErrorShape
	? E
	: IsCreateTable<Stmt> extends true
		? Rounds["length"] extends CreateRounds
			? ErrorAt<TooManyCreateTables, PeekToken<CreateParserMonad<Text, Syntax>, "place">>
			: Creates extends 199
				? [0, [...Rounds, 0]]
				: [Inc<Creates>, Rounds]
		: [Creates, Rounds]

/** `CREATE [TEMP | TEMPORARY | UNLOGGED] TABLE` at the start of `Stmt` (after whitespace and comments). */
type IsCreateTable<Stmt extends string> =
	Lowercase<SkipBlank<Stmt>> extends `create${Blank}${infer R}`
		? SkipBlank<R> extends `table${Blank}${string}`
			? true
			: SkipBlank<R> extends `${"temp" | "temporary" | "unlogged"}${Blank}${infer R2}`
				? SkipBlank<R2> extends `table${Blank}${string}`
					? true
					: false
				: false
		: false

type Blank = " " | "\n" | "\t" | "\r"

/** `S` without its leading whitespace and comments. */
type SkipBlank<S extends string> = S extends `${Blank}${infer R}`
	? SkipBlank<R>
	: S extends `--${string}\n${infer R}`
		? SkipBlank<R>
		: S extends `/*${string}*/${infer R}`
			? SkipBlank<R>
			: S

/** The limit error of the statement that starts `Text`, from its tokens, or `null`. */
type WalkStatementOf<Text extends string, Syntax extends string> =
	WalkStatement<CreateParserMonad<Text, Syntax>> extends [infer _Rest extends ParserMonad, infer Status]
		? Status
		: never

/** The walk of one statement from its first token `M`: 8 batches, then 5500 if it goes on: `[rest, null | error]`. */
type WalkStatement<
	M extends ParserMonad,
	Start extends TokenPlace | null = null, // the place of the statement's first token, read at the first batch
	Batches extends readonly unknown[] = [],
	Brackets extends readonly Bracket[] = [],
	Queries extends readonly unknown[] = [],
	Scalars extends readonly unknown[] = [],
	InList extends boolean = false,
> =
	WalkBatch<M, Brackets, Queries, Scalars, InList> extends [
		infer Rest extends ParserMonad,
		infer B extends readonly Bracket[],
		infer Q extends readonly unknown[],
		infer Sc extends readonly unknown[],
		infer L extends boolean,
		infer Status,
	]
		? Status extends "more"
			? Batches["length"] extends BatchesBeforeLast
				? PeekToken<Rest> extends TokenEot | TokenKey<";">
					? [Rest, null]
					: [Rest, Start extends TokenPlace ? ErrorAt<TooManyTokens, Start> : never]
				: WalkStatement<
						Rest,
						Start extends TokenPlace ? Start : PeekToken<M, "place">,
						[...Batches, 0],
						B,
						Q,
						Sc,
						L
					>
			: [Rest, Status]
		: never

/** The batches read before the last of the 8. */
type BatchesBeforeLast = 7

/** An open bracket: `q` a query level, `s` a scalar subquery of a select list, `o` any other. */
type Bracket = "q" | "s" | "o"

/** At most {@link BatchTokens} tokens of a statement: `[rest, brackets, queries, scalars, inList, "more" | null | error]`. */
type WalkBatch<
	M extends ParserMonad,
	Brackets extends readonly Bracket[],
	Queries extends readonly unknown[],
	Scalars extends readonly unknown[],
	InList extends boolean,
	Steps extends number = 0,
> = Steps extends BatchTokens
	? [M, Brackets, Queries, Scalars, InList, "more"]
	: PeekToken<M> extends TokenKey<infer K>
		? K extends ";"
			? [M, Brackets, Queries, Scalars, InList, null]
			: K extends "(" | ")" | "select" | "from"
				? SkipToken<M> extends infer R extends ParserMonad
					? KeyToken<PeekToken<R>, Brackets, Queries, Scalars, InList, K> extends [
							infer B extends readonly Bracket[],
							infer Q extends readonly unknown[],
							infer Sc extends readonly unknown[],
							infer L extends boolean,
						]
						? WalkBatch<R, B, Q, Sc, L, Inc<Steps>>
						: [R, Brackets, Queries, Scalars, InList, ErrorAt<NestedTooDeep, PeekToken<M, "place">>]
					: never
				: WalkBatch<SkipToken<M>, Brackets, Queries, Scalars, InList, Inc<Steps>>
		: PeekToken<M> extends
					TokenEot | DbtyperErrorShape // a lexer error is the parser's to report
			? [M, Brackets, Queries, Scalars, InList, null]
			: WalkBatch<SkipToken<M>, Brackets, Queries, Scalars, InList, Inc<Steps>>

/**
 * `[brackets, queries, scalars, inList]` after `(`, `)`, SELECT or FROM followed by the token `Next`, or `null` for a
 * `(` past LIM-4 (5502).
 */
type KeyToken<
	Next,
	Brackets extends readonly Bracket[],
	Queries extends readonly unknown[],
	Scalars extends readonly unknown[],
	InList extends boolean,
	K extends string,
> = K extends "("
	? Next extends
			TokenKey<"select" | "values" | "with"> | TokenIdent<"with"> // WITH reads as a name
		? Queries["length"] extends InnerQueryLevels
			? null
			: InList extends true
				? Scalars["length"] extends MaxScalarLevels
					? null
					: [[...Brackets, "s"], [...Queries, 0], [...Scalars, 0], false]
				: [[...Brackets, "q"], [...Queries, 0], Scalars, false]
		: [[...Brackets, "o"], Queries, Scalars, InList]
	: K extends ")"
		? Brackets extends readonly [...infer Outer extends readonly Bracket[], infer Last]
			? Last extends "o"
				? [Outer, Queries, Scalars, InList]
				: Queries extends readonly [unknown, ...infer Q]
					? Last extends "s"
						? Scalars extends readonly [unknown, ...infer Sc]
							? [Outer, Q, Sc, true]
							: never
						: [Outer, Q, Scalars, false]
					: never
			: [[], Queries, Scalars, InList] // a stray `)`: the parser reports it
		: Brackets extends readonly [...unknown[], "o"]
			? [Brackets, Queries, Scalars, InList] // `extract(year from x)`
			: [Brackets, Queries, Scalars, K extends "select" ? true : false]
