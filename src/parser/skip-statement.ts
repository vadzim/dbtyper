import type { ErrorAt, PeekToken, SkipToken } from "../lexer/parser-monad.ts"
import type { AsIdent, TokenEot, TokenIdent } from "../lexer/sql-lexer.ts"
import type { TokenKey } from "../lexer/sql-lexer.ts"
import type { TokenType } from "../lexer/sql-lexer.ts"
import type { TokenKind } from "../lexer/sql-lexer.ts"
import type { ParserMonad } from "../lexer/parser-monad.ts"
import type { Digit } from "../lexer/sql-lexer-chars.ts"
import type {
	DbtyperErrorShape,
	ErrorPlace,
	ErrorPlaceFrom,
	FormatError,
	Errors,
	StopPlacedCodes,
	TokenPlace,
} from "../dbtyper-error.ts"
import type { JsqlDatabaseShape } from "../core/jsql-shapes.ts"

type SkippedStatement<Token extends TokenType<TokenKind, string> = TokenType<TokenKind, string>> = {
	kind: "skipped-statement"
	token: Token
}

export type ParseSkipStatement<Tokens extends ParserMonad, DB extends JsqlDatabaseShape> =
	SkipBracketedUntil<Tokens> extends [infer Rest extends ParserMonad, infer Result]
		? [SkipToken<Rest>, DB, Result]
		: never

/**
 * `CREATE TRIGGER …` (SQLite, SQLT-23), at the token after `TRIGGER`: skipped as ONE statement although its body
 * `BEGIN stmt; stmt; END` holds `;`. The body ends at the first `END` that is not the end of a `CASE`.
 */
export type ParseSkipTrigger<Tokens extends ParserMonad, DB extends JsqlDatabaseShape> =
	SkipBracketedUntil<Tokens, TokenKey<"begin" | ";"> | TokenEot> extends [
		infer Rest extends ParserMonad,
		infer Result,
	]
		? Result extends DbtyperErrorShape
			? [SkipToken<Rest>, DB, Result]
			: PeekToken<Rest> extends TokenKey<"begin">
				? SkipTriggerBody<SkipToken<Rest>, DB, []>
				: [SkipToken<Rest>, DB, Result]
		: never

type SkipTriggerBody<Tokens extends ParserMonad, DB extends JsqlDatabaseShape, CaseDepth extends unknown[]> =
	PeekToken<Tokens> extends TokenEot
		? [Tokens, DB, FormatError<Errors["TOKEN_NOT_FOUND"], []>]
		: PeekToken<Tokens> extends TokenKey<"case">
			? SkipTriggerBody<SkipToken<Tokens>, DB, [...CaseDepth, 0]>
			: PeekToken<Tokens> extends TokenKey<"end">
				? CaseDepth extends [unknown, ...infer Tail]
					? SkipTriggerBody<SkipToken<Tokens>, DB, Tail>
					: ParseSkipStatement<SkipToken<Tokens>, DB>
				: SkipTriggerBody<SkipToken<Tokens>, DB, CaseDepth>

/**
 * ERR-14, ERR-19: a syntax error (codes 1000-1899: lexer, parser and statement-form errors, and a construct's
 * "Expected …" of another range, `placedBy: "stop"` in the registry, #393) points at the token where the parser
 * stopped, the token a failed parse is skipped from: at the end of the text that is an empty marker just after the
 * last token. Other errors (names, types: their own token, #384, #385) take the statement's first word.
 */
export type SyntaxErrorAt<
	At extends TokenPlace,
	Error extends DbtyperErrorShape,
> = Error["__sql_parser_error_code__"] extends StopPlacedCodes
	? ErrorAt<Error, At>
	: `${Error["__sql_parser_error_code__"]}` extends `1${Exclude<Digit, "9">}${Digit}${Digit}`
		? ErrorAt<Error, At>
		: Error

/**
 * #384, ERR-14, ERR-16: did a statement whose first token has the text `At` after it stop inside itself, at a stream
 * with token `RestToken` and the text `RestAfter` after it (an error about a name returns at the name), not at its
 * `;` or past it, nor at the end of the text. Then the statement loop goes on at the statement's end, skipped to from
 * its start (an inner bracket the parse stopped in is no end), so that the rest of it is not read as
 * statements of its own (a wrong `statement <n>`) and the excerpt goes on to the statement's end. A `;` in a string
 * of the statement reads as one past it: the rest is then read as before. Error path only.
 */
export type StoppedInsideStatement<At extends string, RestToken, RestAfter extends string> = RestToken extends
	TokenEot | TokenKey<";">
	? false
	: At extends `${infer Read}${RestAfter}`
		? Read extends `${string};${string}`
			? false
			: true
		: false

export type SkipFailedExpression<
	Tokens extends ParserMonad,
	Error extends DbtyperErrorShape,
	EndToken extends TokenType<TokenKind, string> = TokenEot | TokenKey<";">,
> =
	SkipBracketedUntil<Tokens, EndToken, [], "batch"> extends [infer Rest extends ParserMonad, unknown]
		? [SkipToken<Rest>, SyntaxErrorAt<PeekToken<Tokens, "place">, Error>]
		: never

export type SkipFailedExpressionWithEnv<
	Tokens extends ParserMonad,
	Error extends DbtyperErrorShape,
	Env,
	EndToken extends TokenType<TokenKind, string> = TokenEot | TokenKey<";">,
> =
	SkipBracketedUntil<Tokens, EndToken, [], "batch"> extends [infer Rest extends ParserMonad, unknown]
		? [SkipToken<Rest>, SyntaxErrorAt<PeekToken<Tokens, "place">, Error>, Env]
		: never

export type SkipFailedStatement<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Error extends DbtyperErrorShape,
	EndToken extends TokenType<TokenKind, string> = TokenEot | TokenKey<";">,
> =
	SkipBracketedUntil<Tokens, EndToken, [], "batch"> extends [infer Rest extends ParserMonad, unknown]
		? [
				SkipToken<Rest>,
				Db,
				SyntaxErrorAt<
					PeekToken<Tokens, "place">,
					StrayBracketOr<PeekToken<Tokens>, PeekToken<Tokens, "place">, Error>
				>,
			]
		: never

/**
 * ERR-17 (#388): a statement that is complete but followed by a closing bracket instead of its `;`
 * (`select 1 + 2) from users`, 1105) has a bracket that was never opened: 1009 at it.
 */
type StrayBracketOr<
	Tok,
	At extends TokenPlace,
	Error extends DbtyperErrorShape,
> = Error["__sql_parser_error_code__"] extends Errors["EXPECTED_SEMICOLON"]["code"]
	? Tok extends TokenKey<ClosingBrackets>
		? UnmatchedClosingBracket<At, Tok["value"]>
		: Error
	: Error

export type SkipFailedQualifiedName<
	Tokens extends ParserMonad,
	Error extends DbtyperErrorShape,
	EndToken extends TokenType<TokenKind, string> = TokenEot | TokenKey<";">,
> =
	SkipBracketedUntil<Tokens, EndToken, [], "batch"> extends [infer Rest extends ParserMonad, unknown]
		? [SkipToken<Rest>, SyntaxErrorAt<PeekToken<Tokens, "place">, Error>, never, never]
		: never

/**
 * How {@link SkipBracketedUntil} walks: a token a step (`skip`), collecting the names it passes (`collect`), or, on the
 * error path, two plain tokens a step (`batch`, {@link SkipPlainTokens}; on the success path it cost +1.3% on the
 * LIM-13 chain).
 */
type SkipMode = "skip" | "collect" | "batch"

/**
 * The stream at the first `EndToken` outside brackets, skipping bracketed text. `ClosingBracketsStack`: the brackets
 * open, innermost first, each as its closing bracket and the stream at its opening one (ERR-17: an unclosed bracket,
 * 1008, points at its opening bracket; an unmatched closing bracket, 1009, at itself).
 */
export type SkipBracketedUntil<
	Tokens extends ParserMonad,
	EndToken extends TokenType<TokenKind, string> = TokenEot | TokenKey<";">,
	ClosingBracketsStack extends OpenBracket[] = [],
	Mode extends SkipMode = "skip",
	Names extends string = never,
> =
	PeekToken<Tokens> extends TokenKey<"(">
		? SkipBracketedUntil<
				SkipToken<Tokens>,
				EndToken,
				[[")", PeekToken<Tokens, "place">], ...ClosingBracketsStack],
				Mode,
				Names
			>
		: PeekToken<Tokens> extends TokenKey<"[">
			? SkipBracketedUntil<
					SkipToken<Tokens>,
					EndToken,
					[["]", PeekToken<Tokens, "place">], ...ClosingBracketsStack],
					Mode,
					Names
				>
			: ClosingBracketsStack extends [
						[infer CurrentClosingBracket extends ClosingBrackets, infer Opening extends TokenPlace],
						...infer Tail extends OpenBracket[],
				  ]
				? PeekToken<Tokens> extends TokenEot
					? [
							Tokens,
							ErrorAt<FormatError<Errors["CLOSING_BRACKET_NOT_FOUND"], [CurrentClosingBracket]>, Opening>,
						]
					: PeekToken<Tokens> extends TokenKey<CurrentClosingBracket>
						? SkipBracketedUntil<SkipToken<Tokens>, EndToken, Tail, Mode, Names>
						: PeekToken<Tokens> extends TokenKey<ClosingBrackets>
							? [Tokens, UnmatchedClosingBracket<PeekToken<Tokens, "place">, PeekToken<Tokens>["value"]>]
							: Mode extends "batch"
								? SkipPlainTokens<Tokens, EndToken> extends [infer T extends ParserMonad, unknown]
									? SkipBracketedUntil<T, EndToken, ClosingBracketsStack, Mode, Names>
									: never
								: SkipBracketedUntil<
										SkipToken<Tokens>,
										EndToken,
										ClosingBracketsStack,
										Mode,
										Mode extends "collect" ? CollectName<Names, PeekToken<Tokens>> : Names
									>
				: PeekToken<Tokens> extends infer EndTok
					? EndTok extends EndToken
						? Mode extends "collect"
							? [Tokens, { names: Names }]
							: [Tokens, SkippedStatement<EndTok>]
						: PeekToken<Tokens> extends TokenEot
							? [Tokens, FormatError<Errors["TOKEN_NOT_FOUND"], []>]
							: PeekToken<Tokens> extends TokenKey<ClosingBrackets>
								? [
										Tokens,
										UnmatchedClosingBracket<PeekToken<Tokens, "place">, PeekToken<Tokens>["value"]>,
									]
								: Mode extends "batch"
									? SkipPlainTokens<Tokens, EndToken> extends [infer T extends ParserMonad, unknown]
										? SkipBracketedUntil<T, EndToken, ClosingBracketsStack, Mode, Names>
										: never
									: SkipBracketedUntil<
											SkipToken<Tokens>,
											EndToken,
											ClosingBracketsStack,
											Mode,
											Mode extends "collect" ? CollectName<Names, PeekToken<Tokens>> : Names
										>
					: never

/**
 * `[stream, null]`: the stream past the current token and the next one when it is plain too (no bracket, no `EndToken`, not the end),
 * which {@link SkipBracketedUntil} would skip one by one: one alias step per token stopped a 1,000-token statement
 * (LIM-1) at TypeScript's 1,000 tail-recursion steps (#464).
 */
type SkipPlainTokens<Tokens extends ParserMonad, EndToken> =
	SkipToken<Tokens> extends infer T1 extends ParserMonad
		? PeekToken<T1> extends SkipStop<EndToken>
			? [T1, null]
			: [SkipToken<T1>, null]
		: never

type SkipStop<EndToken> = EndToken | TokenEot | TokenKey<"(" | "[" | ClosingBrackets>

/**
 * ERR-16 (#388): `[stream, null]`, the stream where the statement that starts at `Start` (`PeekToken<M, "stream">` at
 * it) and whose parse stopped at `Stopped` ends: {@link SkipToStatementEnd} from its start when the parse stopped
 * inside it ({@link StoppedInsideStatement}), else `Stopped`. The statement walk of src/core/error-statement.ts, as
 * the statement loop does it. On the error path only.
 */
export type StatementEnd<Stopped extends ParserMonad, Start> = Start extends [infer S extends ParserMonad]
	? StoppedInsideStatement<PeekToken<S, "after">, PeekToken<Stopped>, PeekToken<Stopped, "after">> extends true
		? SkipToStatementEnd<S>
		: [Stopped, null]
	: [Stopped, null]

/**
 * `[stream, null]`: the stream at the next top-level `;` or the end of the text, past closing brackets that were never
 * opened (#388: `select 1 + 2) from users` is one statement; only a `;` ends one, ERR-11).
 */
export type SkipToStatementEnd<Tokens extends ParserMonad> =
	SkipBracketedUntil<Tokens, TokenEot | TokenKey<";">, [], "batch"> extends [infer R extends ParserMonad, unknown]
		? PeekToken<R> extends TokenKey<ClosingBrackets>
			? SkipToStatementEnd<SkipToken<R>>
			: [R, null]
		: never

/** ERR-17: UNBALANCED_PARENTHESES (1005) at the `(` at `At`, which is not closed. */
export type UnbalancedParenAt<At extends TokenPlace> = ErrorAt<FormatError<Errors["UNBALANCED_PARENTHESES"], []>, At>

/**
 * ERR-17: the error of a bracketed part that does not close where its parser expected: when the bracket at `Open`
 * (`PeekToken<M, "stream">` at it)
 * is never closed in its statement, or a bracket in it is mismatched, that bracket error (1008 at the unclosed
 * bracket, 1009 at the mismatched one), else `E`. On the error path only.
 */
export type BracketErrorOr<Open, E extends DbtyperErrorShape> = Open extends [infer O extends ParserMonad]
	? PeekToken<O> extends TokenKey<infer B extends "(" | "[">
		? // #394: only the text inside the bracket: a closing bracket after it is not this bracket's error
			SkipBracketedUntil<SkipToken<O>, TokenKey<B extends "(" ? ")" : "]">> extends [
				infer _Rest extends ParserMonad,
				infer R,
			]
			? R extends { __sql_parser_error_code__: Errors["TOKEN_NOT_FOUND"]["code"] }
				? ErrorAt<
						FormatError<Errors["CLOSING_BRACKET_NOT_FOUND"], [B extends "(" ? ")" : "]"]>,
						PeekToken<O, "place">
					>
				: R extends DbtyperErrorShape
					? R
					: E
			: E
		: SkipBracketedUntil<O> extends [infer _Rest extends ParserMonad, infer Found]
			? Found extends DbtyperErrorShape
				? Found
				: E
			: E
	: E

/**
 * ERR-17 (#388): {@link BracketErrorOr} for an error `E` of a bracketed part (call arguments, IN list, row, DISTINCT
 * ON) that is an "expected `)`/`]`" error (an error named `…CLOSE_PAREN…` or `…CLOSE_BRACKET…`); any other error of the
 * part (a nested bracket's 1008, a name, a dialect error) is kept. On the error path only.
 */
export type UnclosedOr<Open, E extends DbtyperErrorShape> = E["__sql_parser_error_code__"] extends ExpectedCloseCode
	? BracketErrorOr<Open, E>
	: E

/** The codes of the "expected `)`/`]`" errors, read from the registry by name. */
type ExpectedCloseCode = Errors[Extract<keyof Errors, `${string}CLOSE_${"PAREN" | "BRACKET"}${string}`>]["code"]

/** An open bracket: its closing bracket and the place of the opening one. */
type OpenBracket = [ClosingBrackets, TokenPlace]

/** ERR-17: 1009 at the closing bracket `Value` at `At`. */
type UnmatchedClosingBracket<At extends TokenPlace, Value extends string> = ErrorAt<
	FormatError<Errors["UNMATCHED_CLOSING_BRACKET"], [Value]>,
	At
>

/** In `collect` mode (a named CHECK, #179): the names the skipped tokens hold. */
type CollectName<Names extends string, Tok> =
	AsIdent<Tok> extends TokenIdent<infer N extends string> ? Names | N : Names

type ClosingBrackets = ")" | "]"

/**
 * ERR-17 (#393): a bracket never closed anywhere in the text is 1008 at its opening bracket, also where the construct
 * that holds it has a missing-bracket code of its own (`cast(id as text from t`, 4501; `values (1`, 1203): the
 * syntax error `E` of a failed statement (`Start`: `PeekToken<M, "stream">` at its first word) gives way to the 1008
 * of the first bracket of the statement that the text never closes, unless `E` is written before that bracket
 * (ERR-11: the first error in text order) or is a lexer or bracket error itself. One rule at the statement loop
 * rather than a check at each of the bracketed constructs. Error path only.
 */
export type NeverClosedOr<Start, E extends DbtyperErrorShape> = E extends ErrorPlaceFrom
	? E
	: E["__sql_parser_error_code__"] extends BracketErrorCode
		? E
		: Start extends [infer S extends ParserMonad]
			? SkipBracketedUntil<S, TokenEot | TokenKey<";">, [], "batch"> extends [
					infer _Rest extends ParserMonad,
					infer B,
				]
				? B extends ErrorPlace<infer Open extends string> & {
						__sql_parser_error_code__: Errors["CLOSING_BRACKET_NOT_FOUND"]["code"]
					}
					? WrittenBefore<E, Open> extends true
						? E
						: B
					: E
				: E
			: E

type BracketErrorCode = Errors[
	"UNBALANCED_PARENTHESES" | "CLOSING_BRACKET_NOT_FOUND" | "UNMATCHED_CLOSING_BRACKET"]["code"]

/** Is the place of `E` before the token that has the text `Open` after it (places are suffixes of the text, EREG-5). */
type WrittenBefore<E, Open extends string> =
	E extends ErrorPlace<infer At extends string>
		? At extends `${infer Before}${Open}`
			? Before extends ""
				? false
				: true
			: false
		: false
