import type { Inc } from "../core/type-utils.ts"
import type { DialectOnlyError, LexerFact, SyntaxWithoutLexerFact } from "../core/dialect.ts"
import type {
	DialectConstruct,
	DialectPhraseConstruct,
	DialectPhraseHeads,
	LongPhraseHeads,
	ThreeWordPhraseStarts,
} from "../core/dialect-constructs.ts"
import type { DbtyperErrorShape } from "../dbtyper-error.ts"
import type {
	LexerFeatures,
	ReadTokenFromString,
	TokenEot,
	TokenIndexedParam,
	TokenKey,
	TokenStreamHead,
} from "./sql-lexer.ts"
import type { Whitespace } from "./sql-lexer-chars.ts"

export type CreateParserMonad<Query extends string, Syntax extends string = LexerFeatures> = ReadToken<
	Query,
	Syntax,
	ParserCounters<0, []>
>

/**
 * What the token stream counts while it is read: `index`, the number of `?` parameters read so far (SQLT-30), and
 * `probes`, the parameter types the clauses read so far have given to their parameters (#234; `[key, type]` pairs in
 * the order they were found, src/core/param-probe-once.ts). One slot for both, handed on as it is by every token
 * read: a slot of its own for the probes cost every query about 170 instantiations (three per token).
 */
interface ParserCounters<Index extends number, Probes extends readonly unknown[]> {
	index: Index
	probes: Probes
}

type AnyParserCounters = ParserCounters<number, readonly unknown[]>

/**
 * What the token carries after `SkipToken<M, "probes">`: the parameter types recorded on the stream (#234), read with
 * {@link PeekToken} like everything else.
 */
export type TokenWithRecordedProbes<Probes extends readonly unknown[] = readonly unknown[]> = { recordedProbes: Probes }

export type ParserMonad = Buffer<TokenStreamHead, string, string, AnyParserCounters, DbtyperErrorShape | null>

export type EmptyTokenList = Buffer<TokenEot, "", string, AnyParserCounters, DbtyperErrorShape | null>

export type PeekToken<M extends ParserMonad> = M[typeof tokenKey]

/**
 * Source spans (SQLT-28: a result key is the expression text as written). In a SQLite chain every token read carries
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
 * one such primitive), so the two other steps live here too, and neither of them reads a token:
 * - `SkipToken<M, pairs>` (#234): the same position with the `[key, type]` pairs added to the recorded parameter types
 *   (src/core/param-probe-once.ts); the current token and the rest of the text stay as they are.
 * - `SkipToken<M, "probes">`: the same position with a token that carries the recorded parameter types
 *   ({@link TokenWithRecordedProbes}), for `ApplyStatements` at the end of the text.
 */
export type SkipToken<
	M extends ParserMonad,
	Mode extends readonly unknown[] | "probes" | null = null,
> = Mode extends null
	? ReadToken<M[typeof restKey], M[typeof syntaxKey], M[typeof countersKey], M[typeof dialectErrorKey]>
	: Mode extends readonly unknown[]
		? Buffer<
				M[typeof tokenKey],
				M[typeof restKey],
				M[typeof syntaxKey],
				ParserCounters<M[typeof countersKey]["index"], [...M[typeof countersKey]["probes"], ...Mode]>,
				M[typeof dialectErrorKey]
			>
		: Buffer<
				M[typeof tokenKey] & TokenWithRecordedProbes<M[typeof countersKey]["probes"]>,
				M[typeof restKey],
				M[typeof syntaxKey],
				M[typeof countersKey],
				M[typeof dialectErrorKey]
			>

type QuestionKey = TokenKey<"?">

/**
 * A token the short path of {@link ReadToken} does not take: a lexer error, the end of the text (it may carry the
 * recorded error), `?` (a numbered parameter in SQLite) and the first word of a dialect phrase.
 */
type SpecialToken = DbtyperErrorShape | TokenEot | TokenKey<"?" | DialectPhraseHeads>

/** What the lexer returns for a {@link SpecialToken} or with a dialect tag (a third element). */
type SpecialRead = readonly [SpecialToken, ...unknown[]] | readonly [unknown, unknown, unknown]

type ReadToken<
	_Rest extends string,
	Syntax extends string,
	Counters extends AnyParserCounters,
	Recorded extends DbtyperErrorShape | null = null,
> =
	ReadTokenFromString<_Rest, Syntax> extends infer Read
		? ReadTokenResult<Read, _Rest, Syntax, Counters, Recorded>
		: never

/**
 * The stream at the token the lexer read (`Read`). Every token of every statement goes through here, so the common
 * case (a word, a number, a string, punctuation: nothing to record, nothing to count) is one test and one `Buffer`;
 * {@link ReadSpecialToken} gives the same stream for such a token, with more steps.
 */
type ReadTokenResult<
	Read,
	From extends string,
	Syntax extends string,
	Counters extends AnyParserCounters,
	Recorded extends DbtyperErrorShape | null,
> = Read extends SpecialRead
	? ReadSpecialToken<Read, From, Syntax, Counters, Recorded>
	: Read extends [infer Token extends TokenStreamHead, infer Rest extends string]
		? Buffer<WithSource<Token, From, Syntax>, Rest, Syntax, Counters, Recorded>
		: never

type ReadSpecialToken<
	Read,
	_Rest extends string,
	Syntax extends string,
	Counters extends AnyParserCounters,
	Recorded extends DbtyperErrorShape | null,
> = Read extends [
	infer Token extends TokenStreamHead,
	infer Rest extends string,
	...infer Tag extends DialectConstruct[],
]
	? Token extends DbtyperErrorShape
		? // #117: this is the one place every parser's token read goes through, so a lexer error (1001-1004, 1008,
			// 1009) reaches ApplyStatements from any position (WHERE, DDL, INSERT, ...) without per-parser handling;
			// parsers that hit the truncated end-of-text give their own error, which ApplyStatements drops in favour
			// of the lexer error. After a lexer error the rest of the text is dropped and the token is end-of-text,
			// which carries the error; a lexer error is recorded like a dialect error: the root cause
			TokenBuffer<TokenEot, "", _Rest, Syntax, Counters, Recorded extends DbtyperErrorShape ? Recorded : Token>
		: TokenBuffer<
				Token,
				Rest,
				_Rest,
				Syntax,
				Counters,
				Recorded extends DbtyperErrorShape ? Recorded : TokenDialectError<Token, Tag, Rest, Syntax>
			>
	: never

/** The stream at `Token`; `From`: the text it was read from; `Rec`: the first other-dialect or lexer error so far. */
type TokenBuffer<
	Token extends TokenStreamHead,
	Rest extends string,
	From extends string,
	Syntax extends string,
	Counters extends AnyParserCounters,
	Rec extends DbtyperErrorShape | null,
> = Token extends QuestionKey
	? "question-params" extends Syntax
		? Buffer<
				WithSource<TokenIndexedParam<`${Inc<Counters["index"]>}`>, From, Syntax>,
				Rest,
				Syntax,
				ParserCounters<Inc<Counters["index"]>, Counters["probes"]>,
				Rec
			>
		: Buffer<WithSource<Token, From, Syntax>, Rest, Syntax, Counters, Rec>
	: Buffer<WithSource<WithDialectError<Token, Rec>, From, Syntax>, Rest, Syntax, Counters, Rec>

/** SQLite chains only: the token remembers the text it was read from (see {@link SourceSpan}). */
type WithSource<Token, From extends string, Syntax extends string> =
	LexerFact<Syntax, "keepWritten"> extends true ? Token & { from: From } : Token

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
 */
type TokenDialectError<
	Token,
	Tag extends DialectConstruct[],
	Rest extends string,
	Syntax extends string,
> = Tag extends []
	? Token extends TokenKey<DialectPhraseHeads>
		? PhraseError<Token["value"], Rest, Syntax>
		: null
	: DialectOnlyError<Syntax, Tag[0]>

type PhraseError<K extends string, Rest extends string, Syntax extends string> = K extends LongPhraseHeads
	? PhraseErrorAfter<K, NextWord<Rest, Syntax>, Syntax>
	: PhraseErrorAt<DialectPhraseConstruct<K>, Rest, Syntax>

/** `Next`: the word after the head `K` and the text after it. */
type PhraseErrorAfter<K extends string, Next, Syntax extends string> = Next extends [
	infer W2 extends string,
	infer Rest2 extends string,
]
	? `${K} ${W2}` extends ThreeWordPhraseStarts
		? NextWord<Rest2, Syntax> extends [infer W3 extends string, infer Rest3 extends string]
			? [DialectPhraseConstruct<`${K} ${W2} ${W3}`>] extends [never]
				? ShorterPhraseError<K, W2, W3, Syntax>
				: PhraseErrorAt<DialectPhraseConstruct<`${K} ${W2} ${W3}`>, Rest3, Syntax>
			: null
		: [DialectPhraseConstruct<`${K} ${W2}`>] extends [never]
			? PhraseErrorWord<DialectPhraseConstruct<K>, W2, Syntax>
			: PhraseErrorAt<DialectPhraseConstruct<`${K} ${W2}`>, Rest2, Syntax>
	: null

/** The phrase `K W2`, else `K`, when `K W2 W3` is none. */
type ShorterPhraseError<K extends string, W2 extends string, W3 extends string, Syntax extends string> = [
	DialectPhraseConstruct<`${K} ${W2}`>,
] extends [never]
	? PhraseErrorWord<DialectPhraseConstruct<K>, W2, Syntax>
	: PhraseErrorWord<DialectPhraseConstruct<`${K} ${W2}`>, W3, Syntax>

/** The error of the phrase construct `C` (none for `never`), with the next word of `Rest` in its hint. */
type PhraseErrorAt<C, Rest extends string, Syntax extends string> = [C] extends [never]
	? null
	: C extends DialectConstruct
		? DialectOnlyError<Syntax, C> extends null
			? null
			: DialectOnlyError<Syntax, C, NextWord<Rest, Syntax>[0]>
		: null

/** The error of the phrase construct `C` (none for `never`), with `Next` in its hint. */
type PhraseErrorWord<C, Next extends string, Syntax extends string> = [C] extends [never]
	? null
	: C extends DialectConstruct
		? DialectOnlyError<Syntax, C> extends null
			? null
			: DialectOnlyError<Syntax, C, Next>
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

type Buffer<
	Token extends TokenStreamHead,
	Rest extends string,
	Syntax extends string,
	Counters extends AnyParserCounters,
	DialectError extends DbtyperErrorShape | null,
> = {
	[tokenKey]: Token
	[restKey]: Rest
	[syntaxKey]: Syntax
	[countersKey]: Counters
	[dialectErrorKey]: DialectError
}

// it's denied to export one of these symbols and use them outside of this module in any directional or indirectional way:
declare const tokenKey: unique symbol
declare const restKey: unique symbol
declare const syntaxKey: unique symbol
declare const countersKey: unique symbol
declare const dialectErrorKey: unique symbol
