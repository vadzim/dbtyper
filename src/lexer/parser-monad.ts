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
import type { SkipSpaces, Whitespace } from "./sql-lexer-chars.ts"
import type { LexPiece, PieceEntry } from "./sql-lexer-pieces.ts"

export type CreateParserMonad<Query extends string, Syntax extends string = LexerFeatures> = ReadChunk<
	Query,
	Syntax,
	ParserCounters<0, []>,
	null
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

export type ParserMonad = Buffer<
	TokenStreamHead,
	PieceEntry[],
	number,
	string,
	Sep,
	string,
	string,
	AnyParserCounters,
	DbtyperErrorShape | null
>

export type EmptyTokenList = Buffer<TokenEot, [], 0, "", "", "", string, AnyParserCounters, DbtyperErrorShape | null>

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
	? Advance<
			M[typeof piecesKey],
			Inc<M[typeof indexKey]>,
			M[typeof sepKey],
			M[typeof afterKey],
			M[typeof syntaxKey],
			M[typeof countersKey],
			M[typeof dialectErrorKey]
		>
	: Mode extends readonly unknown[]
		? Buffer<
				M[typeof tokenKey],
				M[typeof piecesKey],
				M[typeof indexKey],
				M[typeof restKey],
				M[typeof sepKey],
				M[typeof afterKey],
				M[typeof syntaxKey],
				ParserCounters<M[typeof countersKey]["index"], [...M[typeof countersKey]["probes"], ...Mode]>,
				M[typeof dialectErrorKey]
			>
		: Buffer<
				M[typeof tokenKey] & TokenWithRecordedProbes<M[typeof countersKey]["probes"]>,
				M[typeof piecesKey],
				M[typeof indexKey],
				M[typeof restKey],
				M[typeof sepKey],
				M[typeof afterKey],
				M[typeof syntaxKey],
				M[typeof countersKey],
				M[typeof dialectErrorKey]
			>

/** The next token of the piece `L` (`I`), else the first one of the text after it. */
type Advance<
	L extends PieceEntry[],
	I extends number,
	S extends Sep,
	After extends string,
	Syntax extends string,
	Counters extends AnyParserCounters,
	Rec extends DbtyperErrorShape | null,
> = I extends L["length"] ? ReadChunk<After, Syntax, Counters, Rec> : EntryBuffer<L, I, S, After, Syntax, Counters, Rec>

/** `" "` when the piece ended at a space and text follows, `""` at the end of the text. */
type Sep = " " | ""

/**
 * The first token of `Text` (#267): the text is cut at its first space and the piece before it is lexed through the
 * cached {@link LexPiece}; the stream then walks the piece's tokens and cuts the next piece. A piece that may not be
 * lexed alone is read token by token from the whole text ({@link ReadToken}), as every token was before. A run of
 * spaces is skipped at once.
 */
type ReadChunk<
	Text extends string,
	Syntax extends string,
	Counters extends AnyParserCounters,
	Rec extends DbtyperErrorShape | null,
> = Text extends `${infer P} ${infer After}`
	? P extends ""
		? ReadChunk<SkipSpaces<After, LexerFact<Syntax, "nestedComments">>, Syntax, Counters, Rec>
		: StartPiece<LexPiece<P, Syntax>, P, " ", After, Syntax, Counters, Rec>
	: StartPiece<LexPiece<Text, Syntax>, Text, "", "", Syntax, Counters, Rec>

type StartPiece<
	L,
	P extends string,
	S extends Sep,
	After extends string,
	Syntax extends string,
	Counters extends AnyParserCounters,
	Rec extends DbtyperErrorShape | null,
> = L extends []
	? S extends ""
		? TokenBuffer<TokenEot, [], 0, "", "", "", "", "", "", Syntax, Counters, Rec>
		: ReadChunk<After, Syntax, Counters, Rec>
	: L extends PieceEntry[]
		? EntryBuffer<L, 0, S, After, Syntax, Counters, Rec>
		: ReadToken<`${P}${S}${After}`, Syntax, Counters, Rec>

/** The stream at the token `I` of the piece `L`. */
type EntryBuffer<
	L extends PieceEntry[],
	I extends number,
	S extends Sep,
	After extends string,
	Syntax extends string,
	Counters extends AnyParserCounters,
	Rec extends DbtyperErrorShape | null,
> = L[I] extends infer E extends PieceEntry ? EntryBufferOf<L, I, E, S, After, Syntax, Counters, Rec> : never

type EntryBufferOf<
	L extends PieceEntry[],
	I extends number,
	E extends PieceEntry,
	S extends Sep,
	After extends string,
	Syntax extends string,
	Counters extends AnyParserCounters,
	Rec extends DbtyperErrorShape | null,
> = TokenBuffer<
	E[0],
	L,
	I,
	E[2],
	S,
	After,
	E[1],
	S,
	After,
	Syntax,
	Counters,
	Rec extends DbtyperErrorShape ? Rec : TokenDialectError<E[0], E[3], E[2], S, After, Syntax>
>

type QuestionKey = TokenKey<"?">

type ReadToken<
	_Rest extends string,
	Syntax extends string,
	Counters extends AnyParserCounters,
	Recorded extends DbtyperErrorShape | null = null,
> =
	ReadTokenFromString<_Rest, Syntax> extends [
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
				TokenBuffer<
					TokenEot,
					[],
					0,
					"",
					"",
					"",
					_Rest,
					"",
					"",
					Syntax,
					Counters,
					Recorded extends DbtyperErrorShape ? Recorded : Token
				>
			: TokenBuffer<
					Token,
					[],
					0,
					"",
					"",
					Rest,
					_Rest,
					"",
					"",
					Syntax,
					Counters,
					Recorded extends DbtyperErrorShape ? Recorded : TokenDialectError<Token, Tag, "", "", Rest, Syntax>
				>
		: never

/**
 * The stream at `Token`; `More`: the tokens left in its piece; the text after it is `${R}${S}${After}` and the text it
 * was read from `${From}${FromSep}${FromAfter}`, both joined only where they are read; `Rec`: the first other-dialect
 * or lexer error so far.
 */
type TokenBuffer<
	Token extends TokenStreamHead,
	More extends PieceEntry[],
	I extends number,
	R extends string,
	S extends Sep,
	After extends string,
	From extends string,
	FromSep extends Sep,
	FromAfter extends string,
	Syntax extends string,
	Counters extends AnyParserCounters,
	Rec extends DbtyperErrorShape | null,
> = Token extends QuestionKey
	? "question-params" extends Syntax
		? Buffer<
				WithSource<TokenIndexedParam<`${Inc<Counters["index"]>}`>, From, FromSep, FromAfter, Syntax>,
				More,
				I,
				R,
				S,
				After,
				Syntax,
				ParserCounters<Inc<Counters["index"]>, Counters["probes"]>,
				Rec
			>
		: Buffer<WithSource<Token, From, FromSep, FromAfter, Syntax>, More, I, R, S, After, Syntax, Counters, Rec>
	: Buffer<
			WithSource<WithDialectError<Token, Rec>, From, FromSep, FromAfter, Syntax>,
			More,
			I,
			R,
			S,
			After,
			Syntax,
			Counters,
			Rec
		>

/** SQLite chains only: the token remembers the text it was read from (see {@link SourceSpan}). */
type WithSource<Token, From extends string, FromSep extends Sep, FromAfter extends string, Syntax extends string> =
	LexerFact<Syntax, "keepWritten"> extends true ? Token & { from: `${From}${FromSep}${FromAfter}` } : Token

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
	R extends string,
	S extends Sep,
	After extends string,
	Syntax extends string,
> = Tag extends []
	? Token extends TokenKey<DialectPhraseHeads>
		? PhraseError<Token["value"], `${R}${S}${After}`, Syntax>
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

/**
 * The stream at `Token`: `Pieces`, the tokens left in its piece; `R`, the piece text after it; `S` and `After`, the text
 * after the piece (#267).
 */
type Buffer<
	Token extends TokenStreamHead,
	Pieces extends PieceEntry[],
	Index extends number,
	R extends string,
	S extends Sep,
	After extends string,
	Syntax extends string,
	Counters extends AnyParserCounters,
	DialectError extends DbtyperErrorShape | null,
> = {
	[tokenKey]: Token
	[piecesKey]: Pieces
	[indexKey]: Index
	[restKey]: R
	[sepKey]: S
	[afterKey]: After
	[syntaxKey]: Syntax
	[countersKey]: Counters
	[dialectErrorKey]: DialectError
}

// it's denied to export one of these symbols and use them outside of this module in any directional or indirectional way:
declare const tokenKey: unique symbol
declare const restKey: unique symbol
declare const piecesKey: unique symbol
declare const indexKey: unique symbol
declare const sepKey: unique symbol
declare const afterKey: unique symbol
declare const syntaxKey: unique symbol
declare const countersKey: unique symbol
declare const dialectErrorKey: unique symbol
