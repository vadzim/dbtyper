import type { FormatError, Errors } from "../dbtyper-error.ts"
import type { LexerFact } from "../core/dialect.ts"
import type { Return, TokenKey, TokenString, TokenParam, TokenEot } from "./sql-lexer-tokens.ts"
import type {
	OperatorChars,
	ReadOperator,
	SkipSpaces,
	StartTokenChar,
	TokenChar,
	Digit,
	NonZeroDigit,
	GetNumber,
	GetNumberFrac,
	SomeSymbols,
	Whitespace,
	AsciiChar,
} from "./sql-lexer-chars.ts"
import type {
	ReadIdentWord,
	Tagged,
	IsDialectForbidden,
	IsSqliteNamedParam,
	ReadSqliteParamOrOperator,
	ReadIndexedParam,
	ReadDollarString,
	QuotedIdent,
	ReadSingleQuotedString,
} from "./sql-lexer-read.ts"

export type LexerNamedQueryParams = "named-params"

export type LexerIndexedQueryParams = "indexed-params" | "question-params"

type LexerQueryParams = LexerNamedQueryParams | LexerIndexedQueryParams

export type LexerFeatures = "" | LexerQueryParams

export type ApplyAllowedQueryParams<Syntax extends LexerFeatures, AllowedQueryParams extends LexerQueryParams> =
	Exclude<Syntax, LexerQueryParams> | Extract<Syntax, AllowedQueryParams>

/**
 * An operator token. Where `?` is a parameter (`question-params`, SQLite) it never belongs to an operator: `-?` and
 * `=?` are the operator, then the parameter (#180; PostgreSQL's operator lexing would read `-?` as one operator). The
 * text before the `?` is read again on its own, as an operator ending in `+` / `-` is then cut before them.
 */
export type ReadOperatorIn<S extends string, Syntax extends string> = "question-params" extends Syntax
	? ReadOperator<S> extends [TokenKey<infer Word extends string>, infer Tail extends string]
		? Word extends `${infer Before}?${infer After}`
			? Before extends ""
				? Return<TokenKey<"?">, `${After}${Tail}`>
				: ReadOperator<Before> extends [infer Op, infer Left extends string] // `<>-?`: `<>`, then `-`
					? Return<Op, `${Left}?${After}${Tail}`>
					: never
			: ReadOperator<S>
		: ReadOperator<S>
	: ReadOperator<S>

/**
 * Lex one token from a string (internal). The common characters are tested first (a word, a space, `,` `(` `)` `;`,
 * `.`), the rest in {@link ReadTokenOther}: each conditional nested in one alias doubles TypeScript's work to resolve
 * the branches below it (#227, #235), so the ladders are kept short. The character classes do not overlap, so the
 * order of the tests does not change which reader a character gets.
 */
export type ReadTokenFromString<S extends string, Syntax extends string> = S extends `${infer Head}${infer Rest}`
	? Head extends StartTokenChar
		? ReadIdentWord<S, Syntax>
		: Head extends Whitespace
			? ReadTokenFromString<SkipSpaces<Rest, LexerFact<Syntax, "nestedComments">>, Syntax>
			: Head extends SimpleKeyChar
				? Return<TokenKey<Head>, Rest>
				: Head extends "."
					? ReadDot<Rest>
					: ReadTokenOther<S, Head, Rest, Syntax>
	: Return<TokenEot, "">

/** Characters that are a token of their own and nothing else. */
type SimpleKeyChar = "," | "(" | ")" | ";"

/** `.5` is a number, any other `.` a token of its own. */
type ReadDot<Rest extends string> = Rest extends `${infer Second}${infer Rest2}`
	? Second extends Digit
		? GetNumberFrac<Rest2, `.${Second}`>
		: Return<TokenKey<".">, Rest>
	: Return<TokenKey<".">, Rest>

type ReadTokenOther<
	S extends string,
	Head extends string,
	Rest extends string,
	Syntax extends string,
> = Head extends OperatorChars
	? ReadOperatorToken<S, Head, Rest, Syntax>
	: Head extends Digit
		? GetNumber<Rest, Head>
		: Head extends "'"
			? ReadSingleQuotedString<Rest, Syntax>
			: Head extends ":"
				? ReadColon<Rest, Syntax>
				: Head extends "$"
					? ReadDollar<S, Rest, Syntax>
					: Head extends '"'
						? Rest extends `${infer String}"${infer Rest}`
							? QuotedIdent<String, Rest, Syntax>
							: Return<FormatError<Errors["UNCLOSED_QUOTED_IDENTIFIER"], []>, S>
						: Head extends "["
							? ReadBracket<Head, Rest, Syntax>
							: Head extends AsciiChar
								? Return<TokenKey<Head>, Rest>
								: ReadIdentWord<S, Syntax>

/** An operator character: `--` and `/*` start a comment; `@` and `?` may start a parameter, `` ` `` a quoted name. */
type ReadOperatorToken<
	S extends string,
	Head extends string,
	Rest extends string,
	Syntax extends string,
> = Head extends "/" | "-"
	? Rest extends `${Head extends "/" ? "*" : "-"}${string}`
		? SkipSpaces<S, LexerFact<Syntax, "nestedComments">> extends S
			? Return<FormatError<Errors["UNCLOSED_BLOCK_COMMENT"], []>, S>
			: ReadTokenFromString<SkipSpaces<S, LexerFact<Syntax, "nestedComments">>, Syntax>
		: ReadOperatorIn<S, Syntax>
	: Head extends "@" | "?"
		? ReadSqliteParamOrOperator<S, Head, Rest, Syntax>
		: Head extends "`"
			? ReadBacktick<S, Rest, Syntax>
			: ReadOperatorIn<S, Syntax>

type ReadBacktick<
	S extends string,
	Rest extends string,
	Syntax extends string,
> = Rest extends `${infer Name}\`${infer Rest2}`
	? Tagged<QuotedIdent<Name, Rest2, Syntax>, "sqlite-backtick-ident">
	: ReadOperatorIn<S, Syntax>

type ReadBracket<Head extends string, Rest extends string, Syntax extends string> =
	LexerFact<Syntax, "bracketIdents"> extends true
		? Rest extends `${infer Name}]${infer Rest2}`
			? // `text[]`, `array[1, 2]`, `array['a']`, `a[1]` keep their brackets (SQLT-53)
				Name extends "" | `${string},${string}` | `${string}'${string}` | `${Digit}${string}`
				? Return<TokenKey<Head>, Rest>
				: QuotedIdent<Name, Rest2, Syntax>
			: Return<TokenKey<Head>, Rest>
		: Return<TokenKey<Head>, Rest>

/** `::`, a `:name` parameter where named parameters are on, else `:`. */
type ReadColon<Rest extends string, Syntax extends string> = Rest extends `${infer Next}${infer Rest2}`
	? Next extends ":"
		? Return<TokenKey<"::">, Rest2>
		: Next extends TokenChar
			? "named-params" extends Syntax
				? ReadNamedParam<Next, Rest2>
				: Return<TokenKey<":">, Rest>
			: Return<TokenKey<":">, Rest>
	: Return<TokenKey<":">, Rest>

/** The parameter `${Next}…` (the prefix `:` / `@` / `$` already read). */
type ReadNamedParam<Next extends string, Rest extends string> =
	ReadTokenChars<Rest> extends { token: infer Token extends string; rest: infer Rest3 extends string }
		? Return<TokenParam<`${Next}${Token}`>, Rest3>
		: never

/** `$`: a SQLite `$name` parameter, a PostgreSQL `$1` parameter or `$$…$$` / `$tag$…$tag$` string, else an error. */
type ReadDollar<
	S extends string,
	Rest extends string,
	Syntax extends string,
> = Rest extends `${infer Next}${infer Rest2}`
	? Next extends "$" | StartTokenChar
		? IsSqliteNamedParam<Syntax, Next> extends true
			? ReadNamedParam<Next, Rest2>
			: ReadDollarStringIn<S, Rest, Syntax>
		: Next extends NonZeroDigit
			? "indexed-params" extends Syntax
				? Tagged<ReadIndexedParam<Next, Rest2>, "pg-positional-param">
				: IsDialectForbidden<Syntax, "pg-positional-param"> extends true
					? Tagged<ReadIndexedParam<Next, Rest2>, "pg-positional-param">
					: UnexpectedAt<S>
			: UnexpectedAt<S>
	: UnexpectedAt<S>

type ReadDollarStringIn<S extends string, Rest extends string, Syntax extends string> =
	LexerFact<Syntax, "dollarStrings"> extends true
		? Tagged<ReadDollarString<Rest>, "pg-dollar-string">
		: IsDialectForbidden<Syntax, "pg-dollar-string"> extends true
			? ReadDollarString<Rest> extends Return<infer Str extends TokenString<string>, infer Rest3 extends string>
				? Tagged<Return<Str, Rest3>, "pg-dollar-string">
				: UnexpectedAt<S>
			: UnexpectedAt<S>

type UnexpectedAt<S extends string> = Return<FormatError<Errors["UNEXPECTED_TOKEN"], [SomeSymbols<S>]>, S>

/**
 * `NonAscii`: a character outside ASCII belongs to the word too (identifiers); once one is read it becomes `"seen"`,
 * and the result carries `nonAscii: "seen"` (the word is then folded ASCII-only, {@link FoldAsciiChars}).
 */
export type ReadTokenChars<
	S extends string,
	Chars = TokenChar,
	NonAscii extends boolean | "seen" = false,
> = OptimizedBySpaceReadTokenChars<S, Chars, NonAscii>

type OptimizedBySpaceReadTokenChars<
	S extends string,
	Chars = TokenChar,
	NonAscii extends boolean | "seen" = false,
> = S extends `${infer SmallerBuffer}\x20${infer Rest extends string}`
	? ReadTokenCharsRaw<SmallerBuffer, Chars, "", NonAscii> extends {
			token: infer T extends string
			rest: infer SmallerRest extends string
			nonAscii: infer N
		}
		? SmallerRest extends ""
			? { token: T; rest: Rest; nonAscii: N }
			: S extends `${T}${infer Rest2}`
				? { token: T; rest: Rest2; nonAscii: N }
				: never
		: ReadTokenCharsRaw<S, Chars, "", NonAscii>
	: ReadTokenCharsRaw<S, Chars, "", NonAscii>

type ReadTokenCharsRaw<
	S extends string,
	Chars = TokenChar,
	Acc extends string = "",
	NonAscii extends boolean | "seen" = false,
> = S extends `${infer C}${infer Rest}`
	? C extends Chars
		? ReadTokenCharsRaw<Rest, Chars, `${Acc}${C}`, NonAscii>
		: NonAscii extends false
			? { token: Acc; rest: S; nonAscii: NonAscii }
			: C extends AsciiChar
				? { token: Acc; rest: S; nonAscii: NonAscii }
				: ReadTokenCharsRaw<Rest, Chars, `${Acc}${C}`, "seen">
	: { token: Acc; rest: ""; nonAscii: NonAscii }

export type {
	TokenKind,
	TokenType,
	TokenKey,
	TokenIdent,
	TokenString,
	TokenInteger,
	TokenFloat,
	TokenNumber,
	TokenParam,
	TokenIndexedParam,
	TokenNamedArg,
	TokenEot,
	TokenStreamHead,
} from "./sql-lexer-tokens.ts"
export type { AsIdent } from "./sql-lexer-words.ts"
