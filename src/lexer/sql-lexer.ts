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

/** Lex one token from a string (internal) */
export type ReadTokenFromString<S extends string, Syntax extends string> = S extends `${infer Head}${infer Rest}`
	? Head extends StartTokenChar
		? ReadIdentWord<Head, Rest, Syntax>
		: Head extends "/"
			? Rest extends `*${string}`
				? SkipSpaces<S, LexerFact<Syntax, "nestedComments">> extends S
					? Return<FormatError<Errors["UNCLOSED_BLOCK_COMMENT"], []>, S>
					: ReadTokenFromString<SkipSpaces<S, LexerFact<Syntax, "nestedComments">>, Syntax>
				: ReadOperatorIn<S, Syntax>
			: Head extends "-"
				? Rest extends `-${string}`
					? ReadTokenFromString<SkipSpaces<S, LexerFact<Syntax, "nestedComments">>, Syntax>
					: ReadOperatorIn<S, Syntax>
				: Head extends "`"
					? Rest extends `${infer Name}\`${infer Rest2}`
						? Tagged<QuotedIdent<Name, Rest2, Syntax>, "sqlite-backtick-ident">
						: ReadOperatorIn<S, Syntax>
					: Head extends "["
						? LexerFact<Syntax, "bracketIdents"> extends true
							? Rest extends `${infer Name}]${infer Rest2}`
								? // `text[]`, `array[1, 2]`, `array['a']`, `a[1]` keep their brackets (SQLT-53)
									Name extends
										"" | `${string},${string}` | `${string}'${string}` | `${Digit}${string}`
									? Return<TokenKey<Head>, Rest>
									: QuotedIdent<Name, Rest2, Syntax>
								: Return<TokenKey<Head>, Rest>
							: Return<TokenKey<Head>, Rest>
						: Head extends "@" | "?"
							? ReadSqliteParamOrOperator<S, Head, Rest, Syntax>
							: Head extends OperatorChars
								? ReadOperatorIn<S, Syntax>
								: Head extends Digit
									? GetNumber<Rest, Head>
									: Head extends "."
										? Rest extends `${infer Second}${infer Rest2}`
											? Second extends Digit
												? GetNumberFrac<Rest2, `${Head}${Second}`>
												: Return<TokenKey<".">, Rest>
											: Return<TokenKey<".">, Rest>
										: Head extends '"'
											? Rest extends `${infer String}"${infer Rest}`
												? QuotedIdent<String, Rest, Syntax>
												: Return<FormatError<Errors["UNCLOSED_QUOTED_IDENTIFIER"], []>, S>
											: Head extends Whitespace
												? ReadTokenFromString<
														SkipSpaces<Rest, LexerFact<Syntax, "nestedComments">>,
														Syntax
													>
												: Head extends "'"
													? ReadSingleQuotedString<Rest, Syntax>
													: Head extends ":"
														? Rest extends `${infer Next}${infer Rest2}`
															? Next extends ":"
																? Return<TokenKey<"::">, Rest2>
																: Next extends TokenChar
																	? "named-params" extends Syntax
																		? ReadTokenChars<Rest2> extends {
																				token: infer Token extends string
																				rest: infer Rest3 extends string
																			}
																			? Return<
																					TokenParam<`${Next}${Token}`>,
																					Rest3
																				>
																			: never
																		: Return<TokenKey<":">, Rest>
																	: Return<TokenKey<":">, Rest>
															: Return<TokenKey<":">, Rest>
														: Head extends "$"
															? Rest extends `${infer Next}${infer Rest2}`
																? Next extends "$" | StartTokenChar
																	? IsSqliteNamedParam<Syntax, Next> extends true
																		? ReadTokenChars<Rest2> extends {
																				token: infer Token extends string
																				rest: infer Rest3 extends string
																			}
																			? Return<
																					TokenParam<`${Next}${Token}`>,
																					Rest3
																				>
																			: never
																		: LexerFact<
																					Syntax,
																					"dollarStrings"
																			  > extends true
																			? Tagged<
																					ReadDollarString<Rest>,
																					"pg-dollar-string"
																				>
																			: IsDialectForbidden<
																						Syntax,
																						"pg-dollar-string"
																				  > extends true
																				? ReadDollarString<Rest> extends Return<
																						infer Str extends
																							TokenString<string>,
																						infer Rest3 extends string
																					>
																					? Tagged<
																							Return<Str, Rest3>,
																							"pg-dollar-string"
																						>
																					: Return<
																							FormatError<
																								Errors["UNEXPECTED_TOKEN"],
																								[SomeSymbols<S>]
																							>,
																							S
																						>
																				: Return<
																						FormatError<
																							Errors["UNEXPECTED_TOKEN"],
																							[SomeSymbols<S>]
																						>,
																						S
																					>
																	: Next extends NonZeroDigit
																		? "indexed-params" extends Syntax
																			? Tagged<
																					ReadIndexedParam<Next, Rest2>,
																					"pg-positional-param"
																				>
																			: IsDialectForbidden<
																						Syntax,
																						"pg-positional-param"
																				  > extends true
																				? Tagged<
																						ReadIndexedParam<Next, Rest2>,
																						"pg-positional-param"
																					>
																				: Return<
																						FormatError<
																							Errors["UNEXPECTED_TOKEN"],
																							[SomeSymbols<S>]
																						>,
																						S
																					>
																		: Return<
																				FormatError<
																					Errors["UNEXPECTED_TOKEN"],
																					[SomeSymbols<S>]
																				>,
																				S
																			>
																: Return<
																		FormatError<
																			Errors["UNEXPECTED_TOKEN"],
																			[SomeSymbols<S>]
																		>,
																		S
																	>
															: Head extends AsciiChar
																? Return<TokenKey<Head>, Rest>
																: ReadIdentWord<Head, Rest, Syntax>
	: Return<TokenEot, "">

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
	TokenEot,
	TokenStreamHead,
} from "./sql-lexer-tokens.ts"
export type { AsIdent } from "./sql-lexer-words.ts"
