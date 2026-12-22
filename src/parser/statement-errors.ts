// The errors of the statement loop (src/parser/parse-sql-statement.ts): which one is reported, in which statement, and
// the hint an unknown column gets.
import type {
	DbtyperError,
	DbtyperErrorShape,
	Errors,
	FormatError,
	StatementPlace,
	TokenPlace,
	WithPlaceOf,
} from "../dbtyper-error.ts"
import type { ErrorLeadArgs } from "./error-message-args.ts"
import type { ConcatErrors } from "./parse-sql-statement-other.ts"

/**
 * ERR-25: an unknown column (UNKNOWN_COLUMN) the text wrote in double quotes gets the hint that double quotes are
 * identifiers (`values ("internal")` meant a string). Read on the error path only, and past the code test only for
 * that error; SQLite folds quoted names, so case is ignored.
 */
export type WithDoubleQuoteHint<Error, Text extends string> = Error extends {
	__sql_parser_error_code__: Errors["UNKNOWN_COLUMN"]["code"]
	__sql_parser_error__: infer M extends string
}
	? ErrorLeadArgs<Error, Errors["UNKNOWN_COLUMN"]> extends [infer Name extends string, string]
		? Lowercase<Text> extends `${string}"${Lowercase<Name>}"${string}`
			? WithPlaceOf<
					Error,
					DbtyperError<
						Errors["UNKNOWN_COLUMN"]["code"],
						`${M}; double quotes are identifiers; use single quotes for strings`
					>
				>
			: Error
		: Error
	: Error

/**
 * ERR-16, ERR-19: the statement of the reported error: the first error wins (ConcatErrors), so the statement of the
 * first one, here the statement at `Tokens` when no error was found before. Read on the error path only.
 */
export type FirstErrorStatement<
	Error extends DbtyperErrorShape | null,
	ErrorStatement extends StatementPlace | null,
	Start extends TokenPlace,
	Next extends TokenPlace,
	Index extends readonly [number, number],
> = Error extends null ? StatementPlace<Start["after"], Next, Index> : ErrorStatement

/**
 * STMT-22, #156: with the flag `single-statement` (a driver that runs only the first statement of a text) a statement
 * that follows another one is an error; the first error stays the reported one. A statement was parsed before when the
 * error or the result is set.
 */
export type ErrorWithSecondStatement<
	Single extends boolean,
	Error extends DbtyperErrorShape | null,
	Result,
> = Single extends true
	? [Error, Result] extends [null, null]
		? Error
		: ConcatErrors<Error, FormatError<Errors["MULTIPLE_STATEMENTS_IN_QUERY"], []>>
	: Error
