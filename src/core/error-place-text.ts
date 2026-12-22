import type {
	DbtyperErrorShape,
	ErrorPlace,
	ErrorPlaceFrom,
	MessageFragments,
	StatementPlace,
	TokenPlace,
} from "../dbtyper-error.ts"
import type { LexerFact } from "./dialect.ts"
import type { SkipSpaces, Whitespace } from "../lexer/sql-lexer-chars.ts"
import type { ReadTokenFromString } from "../lexer/sql-lexer.ts"
import type {
	AtLeast,
	Count,
	CountAdd,
	CountLength,
	CountValue,
	DropFirst,
	First40,
	WideCount,
} from "./text-measure.ts"
import type { Inc } from "./type-utils.ts"

/**
 * EREG-5: the one module that turns the place an error carries (suffixes of the SQL text, src/dbtyper-error.ts) into
 * the text of ERR-13: `error [dbtyper:<code>]: <message> (<place>): <excerpt>`. It runs only where
 * `CheckSqlValid` / `CheckSqlValidForStream` turn an error into its text (src/core/sql-query-types.ts), so nothing
 * here costs a valid query anything (ERR-21, P-12).
 *
 * `S`: the statement of the error (src/parser/parse-sql-statement.ts), whose first word is the place of an error with
 * no token of its own (ERR-19); `null` and no place of its own: the error has no place in the SQL text, and no
 * `(<place>): <excerpt>` part (a parameter value, 2120; ERR-19).
 */
export type ErrorText<E extends DbtyperErrorShape, Sql extends string, Syntax extends string, S> = E extends unknown
	? Spot<E, S, Sql, Syntax> extends [
			infer Marked extends string,
			infer Left extends string,
			infer Right extends string,
			infer Before extends string,
		]
		? Shortened<
				E["__sql_parser_error_code__"],
				E["__sql_parser_error__"],
				Marked,
				Left,
				Right,
				PlaceText<Before, StatementNumber<S, Nested<Syntax>>, Sql>
			>
		: `error [dbtyper:${E["__sql_parser_error_code__"]}]: ${E["__sql_parser_error__"]}`
	: never

/**
 * The excerpt's parts `[marked, left, right]` as written, and `before`, the SQL text before the marked span (for the
 * line and column); `null` when the error has no place. The place is the error's own token when it is found in `Sql`
 * (a type or a DO body is parsed from a text of its own), else the first word of its statement (ERR-19); a lexer
 * error carries the text from its construct's start (ERR-17, {@link ErrorPlaceFrom}).
 */
type Spot<E, S, Sql extends string, Syntax extends string> =
	StatementStart<S, Sql, Syntax> extends [infer StmtFrom extends string, infer Stmt extends string]
		? E extends ErrorPlace<null>
			? // ERR-19: the end of the text: an empty marker just after the last token
				TrimEnd<Sql> extends infer Before extends string
				? ["", LeftContext<TrimEnd<Stmt>, true>, "", Before]
				: never
			: E extends ErrorPlaceFrom<infer From, infer After>
				? SpotAt<From, After, Stmt, S, Sql, Syntax> extends infer Found extends unknown[]
					? Found
					: FirstWordSpot<S, Stmt, Sql, Syntax>
				: E extends ErrorPlace<infer At extends string, infer After>
					? string extends At
						? FirstWordSpot<S, Stmt, Sql, Syntax> // #393: a place widened to `string` is no place
						: [TokenFrom<StmtFrom, At, Syntax>, SpanEnd<StmtFrom, At, After, Syntax>] extends [
									infer From extends string,
									infer End extends string,
							  ]
							? SpotAt<SkipSpaces<From, Nested<Syntax>>, End, Stmt, S, Sql, Syntax>
							: FirstWordSpot<S, Stmt, Sql, Syntax>
					: FirstWordSpot<S, Stmt, Sql, Syntax>
		: null

type Nested<Syntax extends string> = LexerFact<Syntax, "nestedComments">

/**
 * The text after the marked span: `After`; for `{ next }` the text the token before `next` was read from; for
 * `{ tokens }` the text after that many tokens, the first of them read from where `At` is after it.
 */
type SpanEnd<StmtFrom extends string, At extends string, After, Syntax extends string> = After extends {
	next: infer Next extends string
}
	? TokenFrom<StmtFrom, Next, Syntax>
	: After extends { tokens: infer N extends number }
		? AfterTokens<At, N, Syntax>
		: After

/** The text after `N - 1` more tokens of `S` (`[0]` counts the first one, read already). */
type AfterTokens<
	S extends string,
	N extends number,
	Syntax extends string,
	Read extends 0[] = [0],
> = Read["length"] extends N
	? S
	: ReadTokenFromString<S, Syntax> extends [unknown, infer R extends string, ...unknown[]]
		? AfterTokens<R, N, Syntax, [...Read, 0]>
		: S

/** The first word of statement `S` (`null`: no statement, no place). */
type FirstWordSpot<S, Stmt extends string, Sql extends string, Syntax extends string> =
	S extends StatementPlace<infer At> ? SpotAt<Stmt, At, Stmt, S, Sql, Syntax> : null

/**
 * `[text the statement's first word was read from, the statement's text from its first word]` (the whole text when
 * the statement is not known or not found).
 */
type StatementStart<S, Sql extends string, Syntax extends string> =
	S extends StatementPlace<infer At>
		? TokenFrom<Sql, At, Syntax> extends infer From extends string
			? [From, SkipSpaces<From, Nested<Syntax>>]
			: [Sql, SkipSpaces<Sql, Nested<Syntax>>]
		: [Sql, SkipSpaces<Sql, Nested<Syntax>>]

/** The spot whose marked span starts `Start` and ends where `After` starts, in statement `Stmt`. */
type SpotAt<
	Start extends string,
	After extends string,
	Stmt extends string,
	S,
	Sql extends string,
	Syntax extends string,
> = Start extends `${infer Marked}${After}`
	? // the lexer may read the space after a word with it: that space belongs to the right context
		TrimEnd<Marked> extends infer Word extends string
		? Marked extends `${Word}${infer Space}`
			? Sql extends `${infer Before}${Start}`
				? [
						Word,
						LeftContext<
							Stmt extends `${infer Left}${Start}`
								? S extends null
									? AfterLastSemicolon<Left>
									: Left
								: "",
							false
						>,
						RightContext<`${Space}${StatementRest<After, S, Start, Syntax>}`>,
						Before,
					]
				: null
			: null
		: null
	: null

/**
 * ERR-14 (#393): with no statement known (a lexer error past the 190th statement, ERR-Q19), the left context stops at
 * the last `;` before the token, so that it does not come from the statement before it.
 */
type AfterLastSemicolon<S extends string> = S extends `${string};${infer R}` ? AfterLastSemicolon<R> : S

/**
 * ERR-14: `After` up to the end of statement `S`: past a `;` the statement stopped before, else where the text the
 * next statement's first word was read from starts.
 */
type StatementRest<After extends string, S, Start extends string, Syntax extends string> =
	S extends StatementPlace<string, TokenPlace<infer Next, infer Kind>>
		? Kind extends "end"
			? After
			: (Kind extends ";" ? Next : TokenFrom<Start, Next, Syntax>) extends infer End extends string
				? After extends `${infer Head}${End}`
					? Head
					: After
				: After
		: After

/**
 * EREG-5: the text the token was read from that has `Rest` after it, found by reading the tokens of `S` again, the
 * same reads the parser made (TypeScript has them cached: a step costs little); `null` when no token of `S` has it.
 * A token read gives no counted position, so this is how a suffix becomes a place. 190 reads a step (below the 1000
 * steps of a tail-recursive type), 190 steps; the counters are numbers (`Inc`): a tuple counter would spread a longer
 * tuple at every read.
 */
type TokenFrom<S extends string, Rest extends string, Syntax extends string, Round extends number = 0> =
	ReadFrom<S, Rest, Syntax> extends infer R
		? R extends [infer Cont extends string]
			? Round extends 190
				? null
				: TokenFrom<Cont, Rest, Syntax, Inc<Round>>
			: R
		: never

type ReadFrom<S extends string, Rest extends string, Syntax extends string, N extends number = 0> = N extends 190
	? [S]
	: ReadTokenFromString<S, Syntax> extends [unknown, infer R extends string, ...unknown[]]
		? R extends Rest
			? S
			: R extends "" | S
				? null
				: ReadFrom<R, Rest, Syntax, Inc<N>>
		: null

/** Context kept on each side of the token (ERR-14). */
type ContextWidth = 24

/**
 * ERR-14: the left context: at most {@link ContextWidth} characters before the token, whitespace runs as one space,
 * cut only between words, `…` where text of the statement is left out. At the end of the text a space parts it from
 * the empty marker (`where ▶◀`).
 */
type LeftContext<Left extends string, AtEnd extends boolean> =
	TailWindow<Left> extends [infer W extends string, infer Cut extends boolean]
		? LeftWords<Collapse<W>, Cut> extends [infer C extends string, infer Dropped extends boolean]
			? `${Dropped extends true ? "…" : ""}${AtEnd extends true ? (C extends "" | `${string} ` ? C : `${C} `) : C}`
			: never
		: never

/** The last 96 to 160 characters of `S` (raw, not yet collapsed), and whether any were dropped. */
type TailWindow<S extends string, Cut extends boolean = false> =
	AtLeast<S, 352> extends true
		? TailWindow<DropFirst<S, 256>, true>
		: AtLeast<S, 160> extends true
			? TailWindow<DropFirst<S, 64>, true>
			: [S, Cut]

/** Whole words of the end of `C`, at most {@link ContextWidth} characters; a cut window loses its first, partial word. */
type LeftWords<C extends string, Cut extends boolean> = Cut extends true
	? LeftWords<C extends `${string} ${infer R}` ? R : "", false> extends [infer K extends string, boolean]
		? [K, true]
		: never
	: AtLeast<C, 25> extends true
		? LeftWords<C extends `${string} ${infer R}` ? R : "", false> extends [infer K extends string, boolean]
			? [K, true]
			: never
		: [C extends ` ${infer R}` ? R : C, false]

/**
 * ERR-14: the right context: at most {@link ContextWidth} characters after the token, whitespace runs as one space,
 * cut only between words, `…` where text of the statement is left out.
 */
type RightContext<After extends string> =
	RightChars<After> extends [infer Acc extends string, infer Rest extends string]
		? SkipSpaces<Rest> extends ""
			? TrimEnd<Acc>
			: `${TrimEnd<Rest extends `${Whitespace}${string}` ? Acc : DropLastWord<Acc>>}…`
		: never

/** The first {@link ContextWidth} characters of `S` with whitespace runs as one space, and the raw text after them. */
type RightChars<S extends string, Acc extends string = "", N extends unknown[] = []> = N["length"] extends ContextWidth
	? [Acc, S]
	: S extends `${infer C}${infer R}`
		? C extends Whitespace
			? Acc extends `${string} `
				? RightChars<R, Acc, N>
				: RightChars<R, `${Acc} `, [...N, 0]>
			: RightChars<R, `${Acc}${C}`, [...N, 0]>
		: [Acc, ""]

type DropLastWord<S extends string, Kept extends string = ""> = S extends `${infer W} ${infer R}`
	? DropLastWord<R, `${Kept}${W} `>
	: Kept

type TrimEnd<S extends string> = S extends `${infer H}${Whitespace}` ? TrimEnd<H> : S

/** Every run of whitespace as one space (ERR-14: a line break in a literal type shows as `\n`). */
type Collapse<S extends string, Acc extends string = ""> = S extends `${infer C}${infer R}`
	? C extends Whitespace
		? Acc extends `${string} `
			? Collapse<R, Acc>
			: Collapse<R, `${Acc} `>
		: Collapse<R, `${Acc}${C}`>
	: Acc

/**
 * ERR-13, ERR-20: the error text, at most 300 characters (ERR-20; `AtLeast<_, 301>`): first with the whole excerpt, then with the
 * marked token alone, then with every word longer than 40 characters (the substituted names) cut to 40 plus `…`.
 * Code and place are never cut.
 */
type Shortened<
	Code extends number,
	Msg extends string,
	Marked extends string,
	Left extends string,
	Right extends string,
	Place extends string,
> = `error [dbtyper:${Code}]: ${Msg}${Place}: ${Left}▶${Collapse<Marked>}◀${Right}` extends infer Full extends string
	? AtLeast<Full, 301> extends true
		? `error [dbtyper:${Code}]: ${Msg}${Place}: ${Left extends "" ? "" : "…"}▶${Collapse<Marked>}◀${Right extends "" ? "" : "…"}` extends infer Short extends
				string
			? AtLeast<Short, 301> extends true
				? `error [dbtyper:${Code}]: ${CutArgs<Msg, MessageFragments<Code>>}${Place}: ${Left extends "" ? "" : "…"}▶${CutWord<Collapse<Marked>>}◀${Right extends "" ? "" : "…"}`
				: Short
			: never
		: Full
	: never

/**
 * ERR-20 (#393): message `Msg` with each name substituted into it cut ({@link CutWord}): the message is split at the
 * fragments of its registry entry (`Frags`, the first one already read), so a name of many short words is cut too (a
 * cut per word left such a name whole and, past about 47 words, too deep for a literal type). A message that does not
 * split so is kept.
 */
type CutArgs<Msg extends string, Frags, Acc extends string = ""> = Frags extends readonly [
	infer F0 extends string,
	...infer Rest extends readonly string[],
]
	? Msg extends `${F0}${infer After}`
		? CutArgsAfter<After, Rest, `${Acc}${F0}`, Msg>
		: Msg
	: Msg

/** The last name of a message, which runs to its end: a hint added after it (`; did you mean …?`, ERR-25) is kept. */
type CutLast<S extends string> = S extends `${infer Arg}; ${infer Hint}` ? `${CutWord<Arg>}; ${Hint}` : CutWord<S>

type CutArgsAfter<
	S extends string,
	Frags extends readonly string[],
	Acc extends string,
	Msg extends string,
> = Frags extends readonly [infer F extends string, ...infer Rest extends readonly string[]]
	? Rest extends readonly []
		? F extends ""
			? `${Acc}${CutLast<S>}`
			: S extends `${infer Arg}${F}`
				? `${Acc}${CutWord<Arg>}${F}`
				: Msg
		: F extends ""
			? Msg
			: S extends `${infer Arg}${F}${infer R}`
				? CutArgsAfter<R, Rest, `${Acc}${CutWord<Arg>}${F}`, Msg>
				: Msg
	: `${Acc}${S}`

type CutWord<W extends string> = AtLeast<W, 41> extends true ? `${First40<W>}…` : W

/**
 * ERR-13, ERR-15, ERR-16: ` (statement <n>, line <l>, col <c>)`; `statement <n>, ` only when the text holds more
 * than one statement; no place for a text longer than 10000 characters (ERR-21: counting it could end in TS2589; its excerpt is kept).
 */
type PlaceText<Before extends string, Stmt, Sql extends string> =
	AtLeast<Sql, 10001> extends true
		? ""
		: LineAndColumn<Before> extends [infer Line extends number, infer Col extends number]
			? ` (${Stmt extends number ? `statement ${Stmt}, ` : ""}line ${Line}, col ${Col})`
			: ""

/**
 * ERR-15: line and column of the end of `Before`, both from 1: a line ends at `\n` (so `\r\n` is one line end), a
 * column is a UTF-16 unit (a tab is one; a character outside the BMP two, {@link WideCount}).
 */
type LineAndColumn<Before extends string> =
	LastLine<Before> extends [infer Lines extends Count, infer Last extends string]
		? [CountValue<CountAdd<Lines, 1>>, CountValue<WideCount<Last, CountAdd<CountLength<Last>, 1>>>]
		: never

/** The number of line ends in `S` (sixteen at a time where it can) and the text of its last line. */
type LastLine<
	S extends string,
	Lines extends Count = "",
> = S extends `${string}\n${string}\n${string}\n${string}\n${string}\n${string}\n${string}\n${string}\n${string}\n${string}\n${string}\n${string}\n${string}\n${string}\n${string}\n${string}\n${infer R}`
	? LastLine<R, CountAdd<Lines, 16>>
	: S extends `${string}\n${infer R}`
		? LastLine<R, CountAdd<Lines, 1>>
		: [Lines, S]

/**
 * ERR-16: the number of the statement `S`, from 1, when the text holds more than one (`null`: one statement): its
 * index, the statements before it as a {@link Count} (src/parser/parse-sql-statement.ts); an empty statement (`;;`)
 * is not counted, so a first statement followed by empty ones only is the one statement of its text.
 */
type StatementNumber<S, Nested extends boolean> =
	S extends StatementPlace<string, TokenPlace<infer Next, infer Kind>, infer Seen extends Count>
		? Seen extends ""
			? Kind extends "end"
				? null
				: Kind extends ";"
					? EmptyStatementsOnly<Next, Nested> extends true
						? null
						: 1
					: 1
			: CountValue<CountAdd<Seen, 1>>
		: null

/** ERR-16: whether the text `S` after a `;` holds empty statements only (spaces, comments and `;`). */
type EmptyStatementsOnly<S, Nested extends boolean> =
	SkipSpaces<S, Nested> extends infer R extends string
		? R extends ""
			? true
			: R extends `;${infer After}`
				? EmptyStatementsOnly<After, Nested>
				: false
		: false
