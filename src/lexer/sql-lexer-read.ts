import type { DbtyperErrorShape, ErrorPlaceFrom, FormatError, Errors } from "../dbtyper-error.ts"
import type { DialectOnlyError, LexerFact, NameMarkWords } from "../core/dialect.ts"
import type { DialectConstruct } from "../core/dialect-constructs.ts"
import type {
	Return,
	TokenKey,
	TokenIdent,
	TokenString,
	TokenInteger,
	TokenParam,
	TokenIndexedParam,
} from "./sql-lexer-tokens.ts"
import type { NameMark, ServiceWords } from "./sql-lexer-words.ts"
import type {
	SkipSpaces,
	StartTokenChar,
	TokenChar,
	NonZeroDigit,
	GetNumber,
	SomeSymbols,
	IdentChar,
	AsciiChar,
	FoldAsciiCase,
	FoldAsciiChars,
} from "./sql-lexer-chars.ts"
import type { ReadOperatorIn, ReadTokenChars } from "./sql-lexer.ts"

/**
 * An unquoted identifier or keyword at the start of `S` (a letter, `_` or a non-ASCII character). The text up to the
 * next space is taken first (#235): a keyword followed by a space (`select `, `create table `) is that text, found
 * without reading it character by character (a keyword is ASCII letters and `_` only); any other word is read
 * character by character from that text only. When the word ends at the space, the space is dropped with it. Only
 * `left`, `right` and the words the chain's own dialect marks take the slow path ({@link SlowKeyword}; #281: in
 * PostgreSQL no word is marked).
 */
export type ReadIdentWord<S extends string, Syntax extends string> = S extends `${infer Text} ${infer Tail}`
	? Lowercase<Text> extends ServiceWords
		? Lowercase<Text> extends "left" | "right" | NameMarkWords
			? SlowKeyword<Lowercase<Text>, Syntax> extends true
				? ReadPlainWord<Text, Tail, Syntax, Lowercase<Text>>
				: [TokenKey<Lowercase<Text>>, Tail]
			: [TokenKey<Lowercase<Text>>, Tail] // what ReadPlainWord gives any other keyword
		: IdentChars<Text> extends [infer Word extends string, infer Left extends string, infer N]
			? ReadWord<
					Word,
					Left extends "" ? Tail : `${Left} ${Tail}`,
					Syntax,
					N extends "seen" ? FoldAsciiChars<Word> : Lowercase<Word>
				>
			: never
	: IdentChars<S> extends [infer Word extends string, infer Left extends string, infer N]
		? ReadWord<Word, Left, Syntax, N extends "seen" ? FoldAsciiChars<Word> : Lowercase<Word>>
		: never

/**
 * `[word, rest, nonAscii]`: `nonAscii` is `"seen"` once a character outside ASCII is read (identifier characters,
 * {@link IdentChar}). The first character is a letter, `_` or outside ASCII.
 * Two characters are read per step while both are ASCII identifier characters (half the steps of a plain name);
 * {@link IdentCharsStep} reads one where that stops: the last character, a character outside ASCII, the end.
 */
type IdentChars<
	S extends string,
	Acc extends string = "",
	NonAscii extends true | "seen" = true,
> = S extends `${infer C}${infer D}${infer Rest}`
	? C extends IdentChar
		? D extends IdentChar
			? IdentChars<Rest, `${Acc}${C}${D}`, NonAscii>
			: D extends AsciiChar
				? [`${Acc}${C}`, `${D}${Rest}`, NonAscii]
				: IdentChars<Rest, `${Acc}${C}${D}`, "seen">
		: IdentCharsStep<S, Acc, NonAscii>
	: IdentCharsStep<S, Acc, NonAscii>

type IdentCharsStep<
	S extends string,
	Acc extends string,
	NonAscii extends true | "seen",
> = S extends `${infer C}${infer Rest}`
	? C extends IdentChar
		? IdentChars<Rest, `${Acc}${C}`, NonAscii>
		: C extends AsciiChar
			? [Acc, S, NonAscii]
			: IdentChars<Rest, `${Acc}${C}`, "seen">
	: [Acc, "", NonAscii]

/**
 * A token that is a one-dialect construct (src/core/dialect.ts). The parser monad turns the tag into the
 * other-dialect error when the chain's dialect lacks the construct; the token itself is read normally. `End`: the
 * text after the whole construct when it is more than the token (`at time zone`), where the error's marker ends
 * (ERR-18).
 */
export type Tagged<R, Construct extends DialectConstruct, End extends string = never> = R extends [
	infer Token,
	infer Rest,
]
	? Token extends DbtyperErrorShape
		? R
		: [End] extends [never]
			? [Token, Rest, Construct]
			: [Token, Rest, Construct, End]
	: R

/**
 * ERR-17: lexer error `E` placed at the start of the broken construct, the text `S` the token was read from: the
 * marker spans its opening, the quote (`'`, `"`, `` ` ``, `[`), `E'`, the tag of a tagged string (`$$`, `$tag$`) or
 * `/*`, else its first character (a malformed tag: its `$`). Built on the error path only.
 */
export type LexerErrorAt<E extends DbtyperErrorShape, S extends string, Nested extends boolean> =
	SkipSpaces<S, Nested> extends infer From extends string
		? E & ErrorPlaceFrom<From, AfterNamed<E, From> extends infer R extends string ? R : AfterOpening<From>>
		: never

/** #393, ERR-14: an unexpected token (1007) is marked as the text its message names (`▶$1◀`), else `null`. */
type AfterNamed<E, From extends string> = E extends {
	__sql_parser_error_code__: Errors["UNEXPECTED_TOKEN"]["code"]
	__sql_parser_error__: `${string}: ${infer Named}`
}
	? Named extends ""
		? null
		: From extends `${Named}${infer R}`
			? R
			: null
	: null

type AfterOpening<S extends string> = S extends `${"e" | "E"}'${infer R}`
	? R
	: S extends `/*${infer R}`
		? R
		: S extends `$${infer R}`
			? R extends `${infer Tag}$${infer R2}`
				? ReadTokenChars<Tag> extends { rest: "" }
					? R2
					: R
				: R
			: S extends `${string}${infer R}`
				? R
				: S

export type IsDialectForbidden<Syntax extends string, Construct extends DialectConstruct> =
	DialectOnlyError<Syntax, Construct> extends null ? false : true

/**
 * SQLite parameter forms beyond `:name` and `?` (SQLT-30, #65): `@name` and `$name` are named like `:name`, `?NNN`
 * is the numbered form of `?`. They exist in a SQLite chain only; elsewhere `@`, `$name` and `?` are what they were.
 */
export type IsSqliteNamedParam<Syntax extends string, Next extends string> =
	LexerFact<Syntax, "atParams"> extends true
		? "named-params" extends Syntax
			? Next extends "$"
				? false
				: true
			: false
		: false

export type ReadSqliteParamOrOperator<
	S extends string,
	Head extends string,
	Rest extends string,
	Syntax extends string,
> =
	LexerFact<Syntax, "atParams"> extends true
		? Rest extends `${infer Next}${infer Rest2}`
			? Head extends "@"
				? Next extends StartTokenChar
					? "named-params" extends Syntax
						? ReadTokenChars<Rest2> extends {
								token: infer Token extends string
								rest: infer Rest3 extends string
							}
							? [TokenParam<`${Next}${Token}`>, Rest3]
							: never
						: ReadOperatorIn<S, Syntax>
					: ReadOperatorIn<S, Syntax>
				: Next extends NonZeroDigit
					? "question-params" extends Syntax
						? ReadIndexedParam<Next, Rest2>
						: ReadOperatorIn<S, Syntax>
					: ReadOperatorIn<S, Syntax>
			: ReadOperatorIn<S, Syntax>
		: Head extends "@"
			? AtNameElsewhere<S, Rest, Syntax>
			: ReadOperatorIn<S, Syntax>

/**
 * PGT-38: `@name` in a chain without SQLite's `@` parameters is SQLite-only: read as the parameter, tagged, so the
 * other-dialect error wins. `@` before anything but a name stays the operator.
 */
type AtNameElsewhere<
	S extends string,
	Rest extends string,
	Syntax extends string,
> = Rest extends `${infer Next extends StartTokenChar}${infer Rest2}`
	? IsDialectForbidden<Syntax, "sqlite-at-param"> extends true
		? ReadTokenChars<Rest2> extends { token: infer Token extends string; rest: infer Rest3 extends string }
			? Tagged<[TokenParam<`${Next}${Token}`>, Rest3], "sqlite-at-param">
			: never
		: ReadOperatorIn<S, Syntax>
	: ReadOperatorIn<S, Syntax>

export type ReadIndexedParam<Head extends string, Rest extends string> =
	GetIndexingNumber<Head, Rest> extends Return<infer Index extends TokenInteger<string>, infer Rest2 extends string>
		? [TokenIndexedParam<Index["value"]>, Rest2]
		: [
				FormatError<
					Errors["INVALID_INDEXED_PARAM"],
					[`$${Head}${ReadTokenChars<Rest, TokenChar | "." | "+" | "-">["token"]}`]
				>,
				Rest,
			]

type GetIndexingNumber<Head extends string, Rest extends string> =
	GetNumber<Rest, Head> extends Return<infer Number extends TokenInteger<string>, infer Rest2 extends string>
		? IsIndexingNumber<Number["value"]> extends true
			? [Number, Rest2]
			: [FormatError<Errors["UNEXPECTED_TOKEN"], [SomeSymbols<Rest>]>, Rest]
		: [FormatError<Errors["UNEXPECTED_TOKEN"], [SomeSymbols<Rest>]>, Rest]

type IsIndexingNumber<S extends string> = S extends `${string}_${string}`
	? false
	: S extends `0${string}`
		? false
		: true

export type ReadDollarString<S extends string> = S extends `${infer Head}${infer Rest}`
	? Head extends "$"
		? Rest extends `${infer String}$$${infer Rest2}`
			? [TokenString<String>, Rest2]
			: [FormatError<Errors["UNCLOSED_TAGGED_STRING"], []>, S]
		: Head extends StartTokenChar
			? Rest extends `${infer Tag}$${infer Rest2}`
				? ReadTokenChars<Tag> extends { rest: "" }
					? Rest2 extends `${infer String}$${Head}${Tag}$${infer Rest3}`
						? [TokenString<String>, Rest3]
						: [FormatError<Errors["UNCLOSED_TAGGED_STRING"], []>, S]
					: [FormatError<Errors["WRONG_STRING_TAG"], []>, S]
				: [FormatError<Errors["WRONG_STRING_TAG"], []>, S]
			: [FormatError<Errors["WRONG_STRING_TAG"], []>, S]
	: [FormatError<Errors["WRONG_STRING_TAG"], []>, S]

/**
 * A word as written (`Word`): identifier or keyword, lower-cased. In a SQLite chain (SQLT-27, SQLT-67) an identifier
 * also remembers how it was written (`written`), because a result key is named as written in the query; `X'…'` is a
 * blob literal (SQLT-29).
 */
type ReadWord<Word extends string, Tail extends string, Syntax extends string, L extends string> = Word extends
	"x" | "X"
	? LexerFact<Syntax, "blobLiterals"> extends true
		? Tail extends `'${infer Body}'${infer Rest2}`
			? [TokenString<Body> & { blob: true }, Rest2]
			: ReadPlainWord<Word, Tail, Syntax, L>
		: ReadPlainWord<Word, Tail, Syntax, L>
	: Word extends "e" | "E"
		? LexerFact<Syntax, "escapeStrings"> extends true
			? Tail extends `'${infer Body}`
				? ReadEscapeString<Body>
				: ReadPlainWord<Word, Tail, Syntax, L>
			: ReadPlainWord<Word, Tail, Syntax, L>
		: L extends "at"
			? ReadAtWord<Word, Tail, Syntax, LexerFact<Syntax, "atTimeZone">>
			: ReadPlainWord<Word, Tail, Syntax, L>

/**
 * #250: `AT TIME ZONE` and `AT LOCAL` are one key token each (lexer fact `atTimeZone`), so the expression parser sees
 * the postfix in one token (it cannot look two tokens ahead); `at` before anything else is the plain word (an alias, a
 * column). Without the fact (#281) `at` is always the word, and before `time zone` it carries the other-dialect tag
 * (1900, DSEL-5); `at local` is then a column `at` with the alias `local`.
 */
type ReadAtWord<Word extends string, Tail extends string, Syntax extends string, Token> =
	NextLowerWord<Tail, Syntax> extends [infer W1, infer R1 extends string]
		? W1 extends "local"
			? Token extends true
				? [TokenKey<"at local">, R1]
				: ReadPlainWord<Word, Tail, Syntax, "at">
			: W1 extends "time"
				? NextLowerWord<R1, Syntax> extends ["zone", infer R2 extends string]
					? Token extends true
						? [TokenKey<"at time zone">, R2]
						: Tagged<ReadPlainWord<Word, Tail, Syntax, "at">, "pg-at-time-zone", R2>
					: ReadPlainWord<Word, Tail, Syntax, "at">
				: ReadPlainWord<Word, Tail, Syntax, "at">
		: ReadPlainWord<Word, Tail, Syntax, "at">

/** The next word of `S` after spaces and comments, folded to lower case, and the text after it. */
type NextLowerWord<S extends string, Syntax extends string> =
	IdentChars<SkipSpaces<S, LexerFact<Syntax, "nestedComments">>> extends [infer W extends string, infer R, unknown]
		? [Lowercase<W>, R]
		: never

/**
 * The body of an `E'…'` string (#246), after its opening quote: a backslash escapes the next character (`\'` is a
 * quote, `\\` a backslash, `\n` `\t` `\r` a control character, any other is itself) and `''` is a quote, as in
 * PostgreSQL. One step per escape: the text up to the first quote is taken at once when it holds no backslash.
 */
type ReadEscapeString<S extends string, Acc extends string = ""> = S extends `${infer P}'${infer R}`
	? P extends `${string}\\${string}`
		? ReadEscapeStep<S, Acc>
		: R extends `'${infer R2}`
			? ReadEscapeString<R2, `${Acc}${P}'`>
			: [TokenString<`${Acc}${P}`>, R]
	: ReadEscapeStep<S, Acc>

type ReadEscapeStep<S extends string, Acc extends string> = S extends `${infer P}\\${infer C}${infer R}`
	? ReadEscapeString<R, `${Acc}${P}${C extends keyof EscapedChars ? EscapedChars[C] : C}`>
	: [FormatError<Errors["UNCLOSED_STRING_LITERAL"], []>, S]

type EscapedChars = { n: "\n"; t: "\t"; r: "\r"; b: "\b"; f: "\f" }

/** `L`: the word folded to lower case, ASCII letters only, as both engines fold unquoted names (STMT-25). */
type ReadPlainWord<Word extends string, Tail extends string, Syntax extends string, L extends string> =
	LexerFact<Syntax, "keepWritten"> extends true
		? ReadSqliteWord<Word, Tail, L, Syntax>
		: LexerFact<Syntax, "callableJoinWords"> extends true
			? L extends "left" | "right"
				? // `left(s, n)` and `right(s, n)` are functions (PGT-28); the join keywords are never followed by `(`
					Tail extends `(${string}`
					? [TokenIdent<L>, Tail]
					: [WordToken<L, Syntax>, Tail]
				: [WordToken<L, Syntax>, Tail]
			: [WordToken<L, Syntax>, Tail]

/**
 * The token of the folded word `L`: keyword or identifier, with the dialect's name mark (#253, {@link NameMark}) for the
 * few words of `NameMarkWords`. It depends on the word and the dialect only, so TypeScript reuses it for every
 * occurrence of the word.
 */
type WordToken<L extends string, Syntax extends string> = L extends NameMarkWords
	? NameMark<CheckIdentOrKey<L>, Syntax>
	: CheckIdentOrKey<L>

/**
 * #281: whether the keyword `L` needs {@link ReadPlainWord} in this dialect: `left` / `right` (PGT-28) and the words
 * the dialect marks (lexer facts `nameKeywords`, `reservedNames`). It depends on the word and the dialect only, so it
 * is computed once per word and dialect.
 */
type SlowKeyword<L extends string, Syntax extends string> = L extends
	"left" | "right" | LexerFact<Syntax, "nameKeywords"> | LexerFact<Syntax, "reservedNames">
	? true
	: false

type ReadSqliteWord<Word extends string, Tail extends string, L extends string, Syntax extends string> =
	WordToken<L, Syntax> extends infer T
		? T extends TokenIdent<string>
			? WithWritten<T, L, Word, Tail>
			: [T, Tail]
		: never

/** A quoted identifier (`"x"`, and in SQLite `` `x` `` and `[x]`): its case is kept, except in SQLite, where names match case-insensitively (SQLT-27). */
/**
 * A quoted name after its opening `"`: `[name, rest]`, `null` when it is never closed. A doubled `""` inside is one `"`
 * (`"b""c"` is the name `b"c`, #415), as in both engines.
 */
export type ReadQuotedName<S extends string, Acc extends string = ""> = S extends `${infer P}"${infer R}`
	? R extends `"${infer R2}`
		? ReadQuotedName<R2, `${Acc}${P}"`>
		: [`${Acc}${P}`, R]
	: null

export type QuotedIdent<Name extends string, Rest extends string, Syntax extends string> =
	LexerFact<Syntax, "foldQuoted"> extends true
		? FoldAsciiCase<Name> extends infer L extends string
			? WithWritten<TokenIdent<L>, L, Name, Rest>
			: never
		: [TokenIdent<Name>, Rest]

/** The identifier token remembers how it was written, only when that differs from its folded value `L` (cheaper tokens). */
type WithWritten<
	T extends TokenIdent<string>,
	L extends string,
	Written extends string,
	Rest extends string,
> = L extends Written ? [T, Rest] : [T & { written: Written }, Rest]

export type ReadSingleQuotedString<S extends string, Syntax extends string = ""> = S extends `${infer P1}'${infer R1}`
	? R1 extends `'${infer R2}`
		? ReadSingleQuotedString<R2, Syntax> extends Return<
				TokenString<infer P2 extends string>,
				infer R3 extends string
			>
			? [TokenString<`${P1}'${P2}`>, R3]
			: [FormatError<Errors["UNCLOSED_STRING_LITERAL"], []>, S]
		: SkipSpaces<R1, LexerFact<Syntax, "nestedComments">> extends infer R4 extends string
			? R4 extends `'${infer R5}`
				? LexerFact<Syntax, "joinStrings"> extends false
					? [TokenString<P1>, R4]
					: ReadSingleQuotedString<R5, Syntax> extends Return<
								TokenString<infer P6 extends string>,
								infer R6 extends string
						  >
						? [TokenString<`${P1}${P6}`>, R6]
						: [FormatError<Errors["UNCLOSED_STRING_LITERAL"], []>, S]
				: [TokenString<P1>, R4]
			: never
	: [FormatError<Errors["UNCLOSED_STRING_LITERAL"], []>, S]

type CheckIdentOrKey<S extends string> = S extends ServiceWords ? TokenKey<S> : TokenIdent<S>
