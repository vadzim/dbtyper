import type { Dec, Inc, IncTable } from "../core/type-utils.ts"
import type { DialectOnlyError, LexerFact, SyntaxWithoutLexerFact } from "../core/dialect.ts"
import type {
	DialectConstruct,
	DialectPhraseConstruct,
	DialectPhraseHeads,
	LongPhraseHeads,
	ThreeWordPhraseStarts,
} from "../core/dialect-constructs.ts"
import type { DbtyperErrorShape, ErrorPlace, TokenPlace } from "../dbtyper-error.ts"
import type {
	MaxQueryLevels,
	MaxScalarLevels,
	NestedTooDeep,
	TooManyCreateTables,
	TooManyTokens,
} from "../core/limits.ts"
import type {
	LexerFeatures,
	ReadTokenFromString,
	TokenEot,
	TokenIndexedParam,
	TokenKey,
	TokenStreamHead,
} from "./sql-lexer.ts"
import type { LexerErrorAt } from "./sql-lexer-read.ts"
import type { ErrorAt } from "./error-places.ts"
import type { Whitespace } from "./sql-lexer-chars.ts"

/** The placing of an error at a token or name: src/lexer/error-places.ts (pure error shapes, no stream). */
export type { ErrorAt, ErrorAtName, ErrorUpTo } from "./error-places.ts"

export type CreateParserMonad<Query extends string, Syntax extends string = LexerFeatures> =
	Lowercase<Query> extends `${string}${GateWord}${string}`
		? ReadToken<Query, ParserContext<Syntax, 0, [], null, GateWord, NoLimits, 0>>
		: ReadToken<Query, ParserContext<Syntax, 0, [], null, "", NoLimits, 0>>

/**
 * The word `SkipToken<M, "mentions word">` tests for (PGT-52: `grouping`). Whether the whole text names it (any letter
 * case) is tested once per text, in the check position of {@link CreateParserMonad} (#372; as an alias argument the
 * test is also instantiated where the text is still generic: +4.5% on the test suite): the per-position test then
 * runs only in a text that names the word, instead of lowercasing the rest of the text at every condition.
 */
type GateWord = "grouping"

/**
 * What the token stream carries from token to token besides the text, in one slot handed on as it is by every token
 * read (#338: one slot instead of three is four instantiations less per token):
 * - `syntax`: the lexer features and the dialect flag;
 * - `index`: the number of `?` parameters read so far (SQLT-30);
 * - `probes`: the parameter types the clauses read so far have given to their parameters (#234; `[key, type]` pairs
 *   in the order they were found, src/core/param-probe-once.ts);
 * - `recorded`: the first other-dialect or lexer error met so far (DSEL-5, DSEL-6, #116 item 25), or `null`;
 * - `mentions`: the {@link GateWord} when the text names it anywhere, else `""` (not `never`: with it two equal
 *   streams compare unequal), fixed when the stream is made;
 * - `limits`: the counts of the size limits ({@link Limits});
 * - `units`: LIM-1's count of the tokens read in the current round ({@link CountedRead}); `next` is the context of the
 *   token after this one, `counted` the tokens that take {@link CountedRead}. A context of each count is made once and
 *   shared by every statement and text that reaches it, so a token pays one lookup for its count (#456).
 */
interface ParserContext<
	Syntax extends string,
	Index extends number,
	Probes extends readonly unknown[],
	Recorded extends DbtyperErrorShape | null,
	Mentions extends string,
	L extends AnyLimits,
	Units extends number,
> {
	syntax: Syntax
	index: Index
	probes: Probes
	recorded: Recorded
	mentions: Mentions
	limits: L
	units: Units
	next: ParserContext<Syntax, Index, Probes, Recorded, Mentions, L, IncTable[Units]>
	/**
	 * Never called: a walk over a type that stops at functions (the deep `never`/`any` check of the type tests) stops
	 * here instead of following `next` through every count (TS2589).
	 */
	(): never
	counted: Units extends RoundEnd ? unknown : SpecialToken
}

type AnyParserContext = ParserContext<
	string,
	number,
	readonly unknown[],
	DbtyperErrorShape | null,
	string,
	AnyLimits,
	number
>

/**
 * LIM-1, LIM-4, LIM-16 (src/core/limits.ts), counted on the stream as the parser reads it (#456):
 * - `rounds`: the rounds of LIM-1's token count in the current statement ({@link CountedRead});
 * - `levels`: the query levels inside the outermost one, counted by `SkipToken<M, "enter query" | "leave query">`;
 * - `scalars`: the scalar subqueries of a SELECT list that the current token is in, counted by
 *   `SkipToken<M, "enter list" | "leave list">`;
 * - `creates`: the CREATE TABLE statements of the script so far (`SkipToken<M, "create table">`), as
 *   `[count, hundreds]` in rounds of 200 because `Inc` counts to 199 only (TLVL-4); 400 is `[0, 2]`.
 */
interface Limits<
	Rounds extends number,
	Levels extends number,
	Scalars extends number,
	Creates extends readonly [number, number],
> {
	rounds: Rounds
	levels: Levels
	scalars: Scalars
	creates: Creates
}

type AnyLimits = Limits<number, number, number, readonly [number, number]>
type NoLimits = Limits<0, 0, 0, [0, 0]>

/**
 * What the token carries after `SkipToken<M, "probes">`: the parameter types recorded on the stream (#234), read with
 * {@link PeekToken} like everything else.
 */
export type TokenWithRecordedProbes<Probes extends readonly unknown[] = readonly unknown[]> = { recordedProbes: Probes }

export type ParserMonad = Buffer<TokenStreamHead, string, AnyParserContext>

export type EmptyTokenList = Buffer<TokenEot, "", AnyParserContext>

/**
 * The current token. `PeekToken<M, "stream">` is the stream itself, kept to be parsed later (SEL-35: a subquery of a
 * SELECT list waits for the FROM items after the list). Reading the same position again costs no lexing: every token
 * read is the instantiation `SkipToken<M>`, which TypeScript caches by its argument, so the second parse finds the
 * tokens already read. It is the one way to keep a position; check-monad counts a stream read by this reader as
 * not consumed, so the parser that keeps it must skip past it as it would past any other text.
 * `PeekToken<M, "place">` is where the current token is (EREG-5, {@link TokenPlace}), for an error: read on the error
 * path only. `PeekToken<M, "after">` is the text after the current token, the part of a place an error keeps (#384).
 * `PeekToken<M, "name">` is the same in a text parsed again for the place of an error (`place-names`,
 * `PlaceNamesFlag` in src/core/dialect-lookup.ts), else `null`: what a name node of the parsed statement keeps (a
 * string, so that a walk over the AST does not walk into a stream). `PeekToken<M, "recorded">` is the first
 * other-dialect or lexer error read so far, or `null` (ERR-16: the statement of such an error,
 * src/core/error-statement.ts; error path only).
 */
export type PeekToken<
	M extends ParserMonad,
	Mode extends "token" | "stream" | "place" | "after" | "name" | "recorded" = "token",
> = Mode extends "token"
	? M[typeof tokenKey]
	: Mode extends "name" // second: read at every name of an expression
		? "place-names" extends M[typeof contextKey]["syntax"]
			? M[typeof restKey]
			: null
		: Mode extends "stream"
			? [M]
			: Mode extends "place"
				? TokenPlace<
						M[typeof restKey],
						M[typeof tokenKey] extends TokenEot
							? "end"
							: M[typeof tokenKey] extends TokenKey<";">
								? ";"
								: "token"
					>
				: Mode extends "after"
					? M[typeof restKey]
					: M[typeof contextKey]["recorded"]

/**
 * Source spans (SQLT-67: a result key is the expression text as written). In a SQLite chain every token read carries
 * `from`, the text it was read from (the whitespace before it included), so the monad itself stays single-pass:
 * a parser reads the tokens with {@link PeekToken} at both ends of a span and {@link SourceSpan} subtracts them.
 * Other dialects pay nothing (no `from`, the span is empty).
 */
export type SourceSpan<Start, End> = Start extends { from: infer From extends string }
	? End extends { from: infer To extends string }
		? From extends `${infer Text}${To}`
			? TrimSpaces<Text>
			: ""
		: ""
	: ""

type TrimSpaces<S extends string> = S extends `${Whitespace}${infer Tail}`
	? TrimSpaces<Tail>
	: S extends `${infer Head}${Whitespace}`
		? TrimSpaces<Head>
		: S

/**
 * The stream after its current token. This is the one type that makes a new stream out of a stream (check-monad allows
 * one such primitive), so the other steps live here too, and neither of them reads a token:
 * - `SkipToken<M, pairs>` (#234): the same position with the `[key, type]` pairs added to the recorded parameter types
 *   (src/core/param-probe-once.ts); the current token and the rest of the text stay as they are.
 * - `SkipToken<M, "probes">`: the same position with a token that carries the recorded parameter types
 *   ({@link TokenWithRecordedProbes}), for `ApplyStatements` at the end of the text.
 * - `SkipToken<M, "mentions word">` (`word` a {@link GateWord}, PGT-52): the same position, the current token carries
 *   `{ mentions: true }` when it is the word or the text after it contains the word in any letter case (one template
 *   test: a cheap gate for a check that only a query naming the word can need), else it is unchanged.
 * - `SkipToken<M, mode>` (a {@link LimitMode}, LIM-4, LIM-16): the same position with a count of {@link Limits}
 *   moved; past the limit, the end of the text carrying its error ({@link CountLimit}).
 */
export type SkipToken<
	M extends ParserMonad,
	Mode extends readonly unknown[] | "probes" | `mentions ${GateWord}` | LimitMode | null = null,
> = Mode extends null
	? ReadToken<M[typeof restKey], M[typeof contextKey]>
	: Mode extends LimitMode
		? CountLimit<M[typeof tokenKey], M[typeof restKey], M[typeof contextKey], Mode>
		: Mode extends readonly unknown[]
			? Buffer<
					M[typeof tokenKey],
					M[typeof restKey],
					ParserContext<
						M[typeof contextKey]["syntax"],
						M[typeof contextKey]["index"],
						[...M[typeof contextKey]["probes"], ...Mode],
						M[typeof contextKey]["recorded"],
						M[typeof contextKey]["mentions"],
						M[typeof contextKey]["limits"],
						M[typeof contextKey]["units"]
					>
				>
			: Mode extends `mentions ${infer Word}`
				? Buffer<
						Word extends M[typeof contextKey]["mentions"]
							? MentionsAt<M[typeof tokenKey], M[typeof restKey], Word>
							: M[typeof tokenKey],
						M[typeof restKey],
						M[typeof contextKey]
					>
				: Buffer<
						M[typeof tokenKey] & TokenWithRecordedProbes<M[typeof contextKey]["probes"]>,
						M[typeof restKey],
						M[typeof contextKey]
					>

/** `Token` marked `{ mentions: true }` when it is `Word` or the text after it names `Word` in any letter case. */
type MentionsAt<Token extends TokenStreamHead, Rest extends string, Word extends string> = Token extends { value: Word }
	? Token & { mentions: true }
	: Lowercase<Rest> extends `${string}${Word}${string}`
		? Token & { mentions: true }
		: Token

type QuestionKey = TokenKey<"?">

/**
 * A token the short path of {@link ReadToken} does not take: a lexer error, the end of the text (it may carry the
 * recorded error), `?` (a numbered parameter in SQLite), `;` (LIM-1 counts again) and the first word of a dialect phrase.
 */
type SpecialToken = DbtyperErrorShape | TokenEot | TokenKey<"?" | ";" | DialectPhraseHeads>

/**
 * The stream at the next token of `_Rest`. Every token of every statement goes through here, so the common case (a
 * word, a number, a string, punctuation: nothing to record, nothing to count) is one test and one `Buffer`, written
 * inline (#338: an alias for this step cost one instantiation per token); {@link ReadSpecialToken} gives the same
 * stream for a {@link SpecialToken} or a read with a dialect tag (a third element, and maybe its end), with more steps.
 * #227: the read is matched as a pair first and only its token is tested. Testing the whole read against a union of
 * tuple types made TypeScript resolve every read tuple's members to look for a discriminant (+39% symbols, +24%
 * memory on a 189-migration SQLite chain). In a SQLite chain the token remembers the text it was read from
 * (lexer fact `keepWritten`, see {@link SourceSpan}). The lexer stays in the check position: passed as an alias
 * argument it is also instantiated where the text is still generic (+5.3% on the #219 chain).
 */
type ReadToken<_Rest extends string, Ctx extends AnyParserContext> =
	ReadTokenFromString<_Rest, Ctx["syntax"]> extends infer Read
		? Read extends [infer Token extends TokenStreamHead, infer Rest extends string]
			? Token extends Ctx["counted"]
				? CountedRead<Read, Token, _Rest, Ctx>
				: LexerFact<Ctx["syntax"], "keepWritten"> extends true
					? Buffer<Token & { from: _Rest }, Rest, Ctx["next"]>
					: Buffer<Token, Rest, Ctx["next"]>
			: Read extends [infer Token, ...unknown[]]
				? CountedRead<Read, Token, _Rest, Ctx>
				: never
		: never

/**
 * LIM-1, LIM-10: the tokens of a statement are counted as they are read, so the 1,001st token of a statement stops the
 * text: it reads as the end of the text carrying `dbtyper:5500` (as a lexer error does, TLVL-18), placed at that token,
 * and the parser never walks a longer statement (#456: no pass over the text before the parse). The count is `units`
 * and `limits.rounds` of the context ({@link ParserContext}); a `;` starts it again. TLVL-4: `Inc` counts to 199 only, so the count
 * goes in rounds of 143 tokens (`units` 0 to {@link RoundEnd}): 7 rounds are 1,001 tokens, so the token that would
 * begin round 7 (counted from 0) is the 1,001st, and a statement shorter than a round never changes its context.
 */
type CountedRead<Read, Token, _Rest extends string, Ctx extends AnyParserContext> =
	Token extends TokenKey<";">
		? ReadSpecialToken<Read, _Rest, AtRound<Ctx, 0>>
		: Ctx["units"] extends RoundEnd
			? Token extends TokenEot | DbtyperErrorShape
				? ReadSpecialToken<Read, _Rest, Ctx>
				: Ctx["limits"]["rounds"] extends LastRound
					? Read extends [unknown, infer Rest extends string, ...unknown[]]
						? TokenBuffer<
								TokenEot,
								"",
								_Rest,
								Ctx,
								Ctx["recorded"] extends DbtyperErrorShape
									? Ctx["recorded"]
									: ErrorAt<TooManyTokens, TokenPlace<Rest, "token">>
							>
						: never
					: ReadSpecialToken<Read, _Rest, AtRound<Ctx, Inc<Ctx["limits"]["rounds"]>>>
			: ReadSpecialToken<Read, _Rest, Ctx["next"]>

/** LIM-1: 143 tokens a round, `units` 0 to 142; 7 * 143 = 1,001 ({@link CountedRead}). */
type RoundEnd = 142
type LastRound = 6

/** `Ctx` at the start of LIM-1's round `Rounds`: no token counted in it yet. */
type AtRound<Ctx extends AnyParserContext, Rounds extends number> = ParserContext<
	Ctx["syntax"],
	Ctx["index"],
	Ctx["probes"],
	Ctx["recorded"],
	Ctx["mentions"],
	[Rounds] extends [Ctx["limits"]["rounds"]]
		? Ctx["limits"]
		: Limits<Rounds, Ctx["limits"]["levels"], Ctx["limits"]["scalars"], Ctx["limits"]["creates"]>,
	0
>

type WithLimits<Ctx extends AnyParserContext, L extends AnyLimits> = ParserContext<
	Ctx["syntax"],
	Ctx["index"],
	Ctx["probes"],
	Ctx["recorded"],
	Ctx["mentions"],
	L,
	Ctx["units"]
>

/** A count of {@link Limits} that a parser moves with `SkipToken<M, mode>`. */
type LimitMode = "enter query" | "leave query" | "enter list" | "leave list" | "create table"

/**
 * The stream at `Token` (`Rest` after it) with the count of `Mode` moved, or, past the limit, the end of the text
 * carrying the limit's error placed at `Token` (5502, 5505; LIM-9, LIM-10).
 */
type CountLimit<
	Token extends TokenStreamHead,
	Rest extends string,
	Ctx extends AnyParserContext,
	Mode extends LimitMode,
> = Mode extends "leave query"
	? MovedLimits<
			Token,
			Rest,
			Ctx,
			Limits<
				Ctx["limits"]["rounds"],
				Dec<Ctx["limits"]["levels"]>,
				Ctx["limits"]["scalars"],
				Ctx["limits"]["creates"]
			>
		>
	: Mode extends "enter query"
		? Ctx["limits"]["levels"] extends Dec<MaxQueryLevels>
			? StopAt<Token, Rest, Ctx, NestedTooDeep>
			: MovedLimits<
					Token,
					Rest,
					Ctx,
					Limits<
						Ctx["limits"]["rounds"],
						Inc<Ctx["limits"]["levels"]>,
						Ctx["limits"]["scalars"],
						Ctx["limits"]["creates"]
					>
				>
		: Mode extends "leave list"
			? MovedLimits<
					Token,
					Rest,
					Ctx,
					Limits<
						Ctx["limits"]["rounds"],
						Ctx["limits"]["levels"],
						Dec<Ctx["limits"]["scalars"]>,
						Ctx["limits"]["creates"]
					>
				>
			: Mode extends "enter list"
				? Ctx["limits"]["scalars"] extends MaxScalarLevels
					? StopAt<Token, Rest, Ctx, NestedTooDeep>
					: MovedLimits<
							Token,
							Rest,
							Ctx,
							Limits<
								Ctx["limits"]["rounds"],
								Ctx["limits"]["levels"],
								Inc<Ctx["limits"]["scalars"]>,
								Ctx["limits"]["creates"]
							>
						>
				: Ctx["limits"]["creates"] extends CreatesAtLimit
					? StopAt<Token, Rest, Ctx, TooManyCreateTables>
					: MovedLimits<
							Token,
							Rest,
							Ctx,
							Limits<
								Ctx["limits"]["rounds"],
								Ctx["limits"]["levels"],
								Ctx["limits"]["scalars"],
								NextCreates<Ctx["limits"]["creates"]>
							>
						>

/** LIM-16: 400 CREATE TABLE statements (src/core/limits.ts) as a count of `creates` ({@link Limits}). */
type CreatesAtLimit = [0, 2]

/** `creates` one CREATE TABLE more, in rounds of 200 (TLVL-4). */
type NextCreates<C extends readonly [number, number]> = C[0] extends 199 ? [0, Inc<C[1]>] : [Inc<C[0]>, C[1]]

type MovedLimits<
	Token extends TokenStreamHead,
	Rest extends string,
	Ctx extends AnyParserContext,
	L extends AnyLimits,
> = Buffer<Token, Rest, WithLimits<Ctx, L>>

/** The end of the text in place of `Token`, carrying `E` placed there (or the error recorded before it). */
type StopAt<
	Token extends TokenStreamHead,
	Rest extends string,
	Ctx extends AnyParserContext,
	E extends DbtyperErrorShape,
> = TokenBuffer<
	TokenEot,
	"",
	Rest,
	Ctx,
	Ctx["recorded"] extends DbtyperErrorShape
		? Ctx["recorded"]
		: ErrorAt<E, TokenPlace<Rest, Token extends TokenEot ? "end" : Token extends TokenKey<";"> ? ";" : "token">>
>

type ReadSpecialToken<Read, _Rest extends string, Ctx extends AnyParserContext> = Read extends [
	infer Token extends TokenStreamHead,
	infer Rest extends string,
	...infer Tag extends [] | [DialectConstruct, ...string[]],
]
	? Token extends DbtyperErrorShape
		? // #117: this is the one place every parser's token read goes through, so a lexer error (1001-1004, 1008,
			// 1009) reaches ApplyStatements from any position (WHERE, DDL, INSERT, ...) without per-parser handling;
			// parsers that hit the truncated end-of-text give their own error, which ApplyStatements drops in favour
			// of the lexer error. After a lexer error the rest of the text is dropped and the token is end-of-text,
			// which carries the error; a lexer error is recorded like a dialect error: the root cause. ERR-17: placed at
			// the start of the broken construct
			TokenBuffer<
				TokenEot,
				"",
				_Rest,
				Ctx,
				Ctx["recorded"] extends DbtyperErrorShape
					? Ctx["recorded"]
					: LexerErrorAt<Token, _Rest, LexerFact<Ctx["syntax"], "nestedComments">>
			>
		: TokenBuffer<
				Token,
				Rest,
				_Rest,
				Ctx,
				Ctx["recorded"] extends DbtyperErrorShape
					? Ctx["recorded"]
					: TokenDialectError<Token, Tag, Rest, Ctx["syntax"]>
			>
	: never

/** The stream at `Token`; `From`: the text it was read from; `Rec`: the first other-dialect or lexer error so far. */
type TokenBuffer<
	Token extends TokenStreamHead,
	Rest extends string,
	From extends string,
	Ctx extends AnyParserContext,
	Rec extends DbtyperErrorShape | null,
> =
	LexerFact<Ctx["syntax"], "keepWritten"> extends true
		? Token extends QuestionKey
			? "question-params" extends Ctx["syntax"]
				? Buffer<
						TokenIndexedParam<`${Inc<Ctx["index"]>}`> & { from: From },
						Rest,
						ParserContext<
							Ctx["syntax"],
							Inc<Ctx["index"]>,
							Ctx["probes"],
							Rec,
							Ctx["mentions"],
							Ctx["limits"],
							Ctx["units"]
						>
					>
				: Buffer<Token & { from: From }, Rest, WithRecorded<Ctx, Rec>>
			: Buffer<WithDialectError<Token, Rec> & { from: From }, Rest, WithRecorded<Ctx, Rec>>
		: Token extends QuestionKey
			? "question-params" extends Ctx["syntax"]
				? Buffer<
						TokenIndexedParam<`${Inc<Ctx["index"]>}`>,
						Rest,
						ParserContext<
							Ctx["syntax"],
							Inc<Ctx["index"]>,
							Ctx["probes"],
							Rec,
							Ctx["mentions"],
							Ctx["limits"],
							Ctx["units"]
						>
					>
				: Buffer<Token, Rest, WithRecorded<Ctx, Rec>>
			: Buffer<WithDialectError<Token, Rec>, Rest, WithRecorded<Ctx, Rec>>

/** `Ctx` with the recorded error `Rec` (the same context when nothing new is recorded). */
type WithRecorded<Ctx extends AnyParserContext, Rec extends DbtyperErrorShape | null> = [Rec] extends [Ctx["recorded"]]
	? Ctx
	: ParserContext<Ctx["syntax"], Ctx["index"], Ctx["probes"], Rec, Ctx["mentions"], Ctx["limits"], Ctx["units"]>

/**
 * The end-of-text token carries the first other-dialect error met in the text (DSEL-5, DSEL-6), so that
 * `ApplyStatements` can report it (lexer errors travel the same way, #116 item 25) (`TokenEotWithDialectError`) through the one reader, {@link PeekToken}.
 */
type WithDialectError<Token, Rec> = Rec extends DbtyperErrorShape
	? Token extends TokenEot
		? TokenEotWithDialectError<Rec>
		: Token
	: Token

export type TokenEotWithDialectError<E extends DbtyperErrorShape = DbtyperErrorShape> = TokenEot & { dialectError: E }

/**
 * Other-dialect error of one token: a construct the lexer tagged, or a keyword phrase of `DialectPhrases` starting at
 * this token (src/core/dialect-constructs.ts); the longest phrase wins. Lookahead runs only for phrase heads, and reads
 * a word only where a longer phrase can still match (#235); the word after the phrase is read for the hint of an error.
 * ERR-18: the error is placed at this token (`Rest`: the text after it), its marker spanning the whole construct;
 * the place is built in the error branches only (a valid query pays nothing for it, ERR-21).
 */
type TokenDialectError<
	Token,
	Tag extends [] | [DialectConstruct, ...string[]],
	Rest extends string,
	Syntax extends string,
> = Tag extends [infer C extends DialectConstruct, ...infer End extends string[]]
	? DialectOnlyError<Syntax, C> extends null
		? null
		: DialectOnlyError<Syntax, C> & ErrorPlace<Rest, End extends [infer E extends string] ? E : Rest>
	: Token extends TokenKey<DialectPhraseHeads>
		? PhraseError<Token["value"], Rest, Syntax>
		: null

type PhraseError<K extends string, Rest extends string, Syntax extends string> = K extends LongPhraseHeads
	? PhraseErrorAfter<K, NextWord<Rest, Syntax>, Rest, Syntax>
	: PhraseErrorAt<DialectPhraseConstruct<K>, Rest, Rest, Syntax>

/** `Next`: the word after the head `K` and the text after it; `Head`: the text after `K`. */
type PhraseErrorAfter<K extends string, Next, Head extends string, Syntax extends string> = Next extends [
	infer W2 extends string,
	infer Rest2 extends string,
]
	? `${K} ${W2}` extends ThreeWordPhraseStarts
		? NextWord<Rest2, Syntax> extends [infer W3 extends string, infer Rest3 extends string]
			? [DialectPhraseConstruct<`${K} ${W2} ${W3}`>] extends [never]
				? ShorterPhraseError<K, W2, W3, Head, Rest2, Syntax>
				: PhraseErrorAt<DialectPhraseConstruct<`${K} ${W2} ${W3}`>, Head, Rest3, Syntax>
			: null
		: [DialectPhraseConstruct<`${K} ${W2}`>] extends [never]
			? PhraseErrorWord<DialectPhraseConstruct<K>, W2, Head, Head, Syntax>
			: PhraseErrorAt<DialectPhraseConstruct<`${K} ${W2}`>, Head, Rest2, Syntax>
	: null

/** The phrase `K W2`, else `K`, when `K W2 W3` is none (`Rest2`: the text after `W2`). */
type ShorterPhraseError<
	K extends string,
	W2 extends string,
	W3 extends string,
	Head extends string,
	Rest2 extends string,
	Syntax extends string,
> = [DialectPhraseConstruct<`${K} ${W2}`>] extends [never]
	? PhraseErrorWord<DialectPhraseConstruct<K>, W2, Head, Head, Syntax>
	: PhraseErrorWord<DialectPhraseConstruct<`${K} ${W2}`>, W3, Head, Rest2, Syntax>

/**
 * The error of the phrase construct `C` (none for `never`), with the next word of `Rest` (the text after the phrase)
 * in its hint, placed from the head (`Head`: the text after it) to the end of the phrase.
 */
type PhraseErrorAt<C, Head extends string, Rest extends string, Syntax extends string> = [C] extends [never]
	? null
	: C extends DialectConstruct
		? DialectOnlyError<Syntax, C> extends null
			? null
			: DialectOnlyError<Syntax, C, NextWord<Rest, Syntax>[0]> & ErrorPlace<Head, Rest>
		: null

/** The error of the phrase construct `C` (none for `never`), with `Next` in its hint, placed as in {@link PhraseErrorAt}. */
type PhraseErrorWord<C, Next extends string, Head extends string, Rest extends string, Syntax extends string> = [
	C,
] extends [never]
	? null
	: C extends DialectConstruct
		? DialectOnlyError<Syntax, C> extends null
			? null
			: DialectOnlyError<Syntax, C, Next> & ErrorPlace<Head, Rest>
		: null

/** The next word (keyword or identifier value, "" for anything else) and the text after it. */
type NextWord<Rest extends string, Syntax extends string> =
	// the phrase check reads plain tokens: `array[1, 2]` is not a `[quoted name]`
	ReadTokenFromString<Rest, SyntaxWithoutLexerFact<Syntax, "bracketIdents">> extends [
		infer Token,
		infer Rest2 extends string,
		...unknown[],
	]
		? [Token extends { kind: "ident" | "key"; value: infer W extends string } ? W : "", Rest2]
		: ["", ""]

type Buffer<Token extends TokenStreamHead, Rest extends string, Ctx extends AnyParserContext> = {
	[tokenKey]: Token
	[restKey]: Rest
	[contextKey]: Ctx
}

// it's denied to export one of these symbols and use them outside of this module in any directional or indirectional way:
declare const tokenKey: unique symbol
declare const restKey: unique symbol
declare const contextKey: unique symbol
