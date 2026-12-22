// The errors of the statement loop (src/parser/parse-sql-statement.ts): which one is reported, in which statement, and
// the hint an unknown column gets.
//
// THE PLACE RULE (ERR-14, ERR-17, ERR-19; #393). Every error gets its place from one of these, the first that applies:
// 1. Its own place: a branch that knows the token wraps the error (`ErrorAt`, `ErrorAtName`, `LexerErrorAt`), on the
//    error path only (ERR-21). Lexer and bracket errors (1000–1899) always carry one.
// 2. A never-closed bracket: a syntax error of a failed statement gives way to 1008 at the first `(` / `[` that is
//    never closed, unless the error is written before that bracket (`NeverClosedOr`, src/parser/skip-statement.ts).
// 3. The stop: a syntax error with no place (registry `placedBy: "stop"`, src/dbtyper-error.ts) points at the token
//    of the stream its parser came back with (`PlacedAtStop` below). This relies on one contract of every parser
//    branch: A BRANCH THAT FAILS RETURNS THE STREAM AT THE TOKEN IT COULD NOT READ (not past it, not before the
//    construct). A branch that cannot keep it (a `SkipFailed*` recovery, which skips to the statement's end) places
//    its error itself, per 1.
// 4. The name: an error found after parsing (registry `placedBy: "name"`, and 25xx–5xxx) is placed by reading the
//    failing statement once more with the `place-names` flag, which gives the nodes the text at their first token
//    (src/core/error-statement.ts).
// 5. Else the statement's first word (ERR-19).
// test/dialects/err-14-place-rule-families-393.test-d.ts checks one error of each family.
import type {
	DbtyperError,
	DbtyperErrorShape,
	ErrorPlace,
	ErrorPlaceFrom,
	Errors,
	FormatError,
	StatementPlace,
	TokenPlace,
	WithPlaceOf,
} from "../dbtyper-error.ts"
import type { ErrorLeadArgs } from "./error-message-args.ts"
import type { ConcatErrors } from "./parse-sql-statement-other.ts"
import type { TokenKey } from "../lexer/sql-lexer.ts"
import type { SyntaxErrorAt } from "./skip-statement.ts"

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
 * #393: it keeps the schema before the statement (`Db`) and a text that reads as the statement (`from`: its first
 * token as the lexer gives it, `select` for `SELECT`, then the text after it as written), so that the place of an error
 * found after parsing reads that one statement again, not the whole text (src/core/error-statement.ts). Every place is
 * a suffix of the text (EREG-5), so the places found in that text are places of the whole text.
 */
export type FirstErrorStatement<
	Error extends DbtyperErrorShape | null,
	ErrorStatement extends StatementPlace | null,
	Start extends TokenPlace,
	Next extends TokenPlace,
	Index extends string,
	Db,
	First,
> = Error extends null
	? StatementPlace<Start["after"], Next, Index> & {
			db: Db
			from: First extends { value: infer V extends string } ? `${V} ${Start["after"]}` : null
		}
	: ErrorStatement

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

/**
 * #387, ERR-14, ERR-19: a syntax error returned with no place (a parser branch that returns `[stream, error]` without
 * a `SkipFailed*` recovery) points at the token of the stream it came back with (`RestToken`, `RestPlace`; `StartAfter`:
 * the text after the statement's first word), the token the parser stopped at:
 * an empty marker after the last token at the end of the text. When that stream is past the statement's `;`, the
 * error keeps its statement's first word. One rule here rather than an `ErrorAt` in each of the about 115 branches;
 * a branch that returns a stream other than the one at its token wraps its error itself. Error path only (ERR-21).
 */
export type PlacedAtStop<
	E extends DbtyperErrorShape,
	StartAfter extends string,
	RestToken,
	RestPlace extends TokenPlace,
> = E extends ErrorPlace | ErrorPlaceFrom
	? E
	: WithinStatement<StartAfter, RestToken, RestPlace["after"]> extends true
		? SyntaxErrorAt<RestPlace, E>
		: E

/** Is the token `RestToken` with the text `RestAfter` after it inside the statement whose first word has `At` after it. */
type WithinStatement<At extends string, RestToken, RestAfter extends string> = At extends `${infer Read}${RestAfter}`
	? RestToken extends TokenKey<";">
		? Read extends `${string};${string};${string}`
			? false
			: true
		: Read extends `${string};${string}`
			? false
			: true
	: false
