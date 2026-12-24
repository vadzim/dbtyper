/**
 * The compile-time size limits (LIM-1, LIM-4, LIM-5, LIM-16) and their errors (LIM-9). LIM-1, LIM-4 and LIM-16 are
 * counted on the token stream as the parser reads it (src/lexer/parser-monad.ts, `SkipToken` modes); a limit passed
 * turns the stream into the end of the text carrying the error, so the parser never walks past it (LIM-10, #456).
 */
import type { DbtyperErrorShape, Errors, FormatError } from "../dbtyper-error.ts"

/** LIM-1: tokens per statement. */
type MaxTokens = 1000
/** LIM-4: query levels, the outermost included, and select lists with a subquery nested in each other. */
export type MaxQueryLevels = 8
export type MaxScalarLevels = 4
/** LIM-16: CREATE TABLE statements per script (counted as `[0, 2]`, two rounds of 200, in src/lexer/parser-monad.ts). */
type MaxCreateTables = 400
/** LIM-5: columns per table, checked where a column is added (CREATE TABLE, ALTER TABLE ADD COLUMN). */
export type MaxTableColumns = 150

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

export type TooManyTokens = FormatError<Errors["STATEMENT_TOO_MANY_TOKENS"], [`${MaxTokens}`, UntypedCall]>
export type NestedTooDeep = FormatError<
	Errors["QUERY_NESTED_TOO_DEEP"],
	[`${MaxQueryLevels}`, `${MaxScalarLevels}`, UntypedCall]
>
export type TooManyCreateTables = FormatError<Errors["SCRIPT_TOO_MANY_CREATE_TABLES"], [`${MaxCreateTables}`]>
export type TooManyColumns = FormatError<Errors["TABLE_TOO_MANY_COLUMNS"], [`${MaxTableColumns}`]>

/** An error of a limit counted on the stream (5500, 5502, 5505): the statement loop stops at it. */
export type LimitError = DbtyperErrorShape & { __sql_parser_error_code__: 5500 | 5502 | 5505 }
