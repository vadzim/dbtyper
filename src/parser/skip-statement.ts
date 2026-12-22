import type { ErrorAt, PeekToken, SkipToken } from "../lexer/parser-monad.ts"
import type { AsIdent, TokenEot, TokenIdent } from "../lexer/sql-lexer.ts"
import type { TokenKey } from "../lexer/sql-lexer.ts"
import type { TokenType } from "../lexer/sql-lexer.ts"
import type { TokenKind } from "../lexer/sql-lexer.ts"
import type { ParserMonad } from "../lexer/parser-monad.ts"
import type { DbtyperErrorShape, FormatError, Errors, TokenPlace } from "../dbtyper-error.ts"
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
 * ERR-14, ERR-19: a syntax error (codes 1000-1899: lexer, parser and statement-form errors) points at the token where
 * the parser stopped, the token a failed parse is skipped from: at the end of the text that is an empty marker just
 * after the last token. Other errors (names, types: their own token, #384, #385) take the statement's first word.
 */
type SyntaxErrorAt<
	At extends TokenPlace,
	Error extends DbtyperErrorShape,
> = `${Error["__sql_parser_error_code__"]}` extends `1${Exclude<Digit, "9">}${Digit}${Digit}`
	? ErrorAt<Error, At>
	: Error

type Digit = "0" | "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9"

export type SkipFailedExpression<
	Tokens extends ParserMonad,
	Error extends DbtyperErrorShape,
	EndToken extends TokenType<TokenKind, string> = TokenEot | TokenKey<";">,
> =
	SkipBracketedUntil<Tokens, EndToken> extends [infer Rest extends ParserMonad, unknown]
		? [SkipToken<Rest>, SyntaxErrorAt<PeekToken<Tokens, "place">, Error>]
		: never

export type SkipFailedExpressionWithEnv<
	Tokens extends ParserMonad,
	Error extends DbtyperErrorShape,
	Env,
	EndToken extends TokenType<TokenKind, string> = TokenEot | TokenKey<";">,
> =
	SkipBracketedUntil<Tokens, EndToken> extends [infer Rest extends ParserMonad, unknown]
		? [SkipToken<Rest>, SyntaxErrorAt<PeekToken<Tokens, "place">, Error>, Env]
		: never

export type SkipFailedStatement<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Error extends DbtyperErrorShape,
	EndToken extends TokenType<TokenKind, string> = TokenEot | TokenKey<";">,
> =
	SkipBracketedUntil<Tokens, EndToken> extends [infer Rest extends ParserMonad, unknown]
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
	SkipBracketedUntil<Tokens, EndToken> extends [infer Rest extends ParserMonad, unknown]
		? [SkipToken<Rest>, SyntaxErrorAt<PeekToken<Tokens, "place">, Error>, never, never]
		: never

/**
 * The stream at the first `EndToken` outside brackets, skipping bracketed text. `ClosingBracketsStack`: the brackets
 * open, innermost first, each as its closing bracket and the stream at its opening one (ERR-17: an unclosed bracket,
 * 1008, points at its opening bracket; an unmatched closing bracket, 1009, at itself).
 */
export type SkipBracketedUntil<
	Tokens extends ParserMonad,
	EndToken extends TokenType<TokenKind, string> = TokenEot | TokenKey<";">,
	ClosingBracketsStack extends OpenBracket[] = [],
	Collect extends boolean = false,
	Names extends string = never,
> =
	PeekToken<Tokens> extends TokenKey<"(">
		? SkipBracketedUntil<
				SkipToken<Tokens>,
				EndToken,
				[[")", PeekToken<Tokens, "place">], ...ClosingBracketsStack],
				Collect,
				Names
			>
		: PeekToken<Tokens> extends TokenKey<"[">
			? SkipBracketedUntil<
					SkipToken<Tokens>,
					EndToken,
					[["]", PeekToken<Tokens, "place">], ...ClosingBracketsStack],
					Collect,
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
						? SkipBracketedUntil<SkipToken<Tokens>, EndToken, Tail, Collect, Names>
						: PeekToken<Tokens> extends TokenKey<ClosingBrackets>
							? [Tokens, UnmatchedClosingBracket<PeekToken<Tokens, "place">, PeekToken<Tokens>["value"]>]
							: SkipBracketedUntil<
									SkipToken<Tokens>,
									EndToken,
									ClosingBracketsStack,
									Collect,
									Collect extends true ? CollectName<Names, PeekToken<Tokens>> : Names
								>
				: PeekToken<Tokens> extends infer EndTok
					? EndTok extends EndToken
						? Collect extends true
							? [Tokens, { names: Names }]
							: [Tokens, SkippedStatement<EndTok>]
						: PeekToken<Tokens> extends TokenEot
							? [Tokens, FormatError<Errors["TOKEN_NOT_FOUND"], []>]
							: PeekToken<Tokens> extends TokenKey<ClosingBrackets>
								? [
										Tokens,
										UnmatchedClosingBracket<PeekToken<Tokens, "place">, PeekToken<Tokens>["value"]>,
									]
								: SkipBracketedUntil<
										SkipToken<Tokens>,
										EndToken,
										ClosingBracketsStack,
										Collect,
										Collect extends true ? CollectName<Names, PeekToken<Tokens>> : Names
									>
					: never

/**
 * ERR-16 (#388): `[stream, null]`, the stream where the statement that starts at `Start` (`PeekToken<M, "stream">` at it) and whose parse
 * stopped at `Stopped` ends: at
 * its top-level `;` or the end of the text (ERR-11). A parse may stop inside its statement (a name error found after
 * FROM, a closing bracket never opened: `select 1 + 2) from users`); that is not where the statement ends. When the
 * parse went past that `;` (a trigger body), `Stopped`. On the error path only.
 */
export type StatementEnd<Stopped extends ParserMonad, Start> =
	PeekToken<Stopped> extends TokenEot | TokenKey<";">
		? [Stopped, null]
		: Start extends [infer S extends ParserMonad]
			? SkipToStatementEnd<S> extends [infer End extends ParserMonad, null]
				? PeekToken<Stopped, "place">["after"] extends `${string}${PeekToken<End, "place">["after"]}`
					? [End, null]
					: [Stopped, null]
				: never
			: [Stopped, null]

/** `[stream, null]`: the stream at the next top-level `;` or the end of the text, past closing brackets that were never opened. */
type SkipToStatementEnd<Tokens extends ParserMonad> =
	SkipBracketedUntil<Tokens> extends [infer R extends ParserMonad, unknown]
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
	? SkipBracketedUntil<O> extends [infer _Rest extends ParserMonad, infer B]
		? B extends DbtyperErrorShape
			? B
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

/** With `Collect` (a named CHECK, #179): the names the skipped tokens hold. */
type CollectName<Names extends string, Tok> =
	AsIdent<Tok> extends TokenIdent<infer N extends string> ? Names | N : Names

type ClosingBrackets = ")" | "]"
