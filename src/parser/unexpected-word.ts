// ERR-23: a word where the parser expects another keyword or clause is reported as that word, with the clause keyword
// one edit away suggested (ERR-Q12 B), not as STMT-9's "Expected semicolon after SELECT", which names the wrong cause.
import type { DbtyperErrorShape, Errors, FormatError } from "../dbtyper-error.ts"
import type { ErrorAt, ParserMonad, PeekToken, SkipToken } from "../lexer/parser-monad.ts"
import type { TokenEot } from "../lexer/sql-lexer.ts"
import type { TokenPlace } from "../dbtyper-error.ts"
import type { ClosestName } from "./name-suggest.ts"

/**
 * The keywords that can follow a SELECT's list or FROM items (a clause, a join, a set operation), in the order a
 * suggestion prefers them: what a misspelled word after a complete SELECT most likely meant.
 */
type SelectClauseKeywords = readonly [
	"where",
	"group",
	"having",
	"window",
	"order",
	"limit",
	"offset",
	"fetch",
	"union",
	"intersect",
	"except",
	"join",
	"inner",
	"left",
	"right",
	"full",
	"cross",
	"natural",
	"using",
	"returning",
	"from",
]

/**
 * ERR-23: the error of a statement whose stream `Start` (`PeekToken<_, "stream">`) begins it and that stopped before its
 * end at the token `Stop` of place `StopPlace` (`E`, STMT-9's 1105). A word read as an implicit alias that is one edit
 * away from a clause keyword (`from users WHER id`, where the parse stops at `id`) is the unexpected word; else the word
 * at `Stop` is (`where id = 1 grup by`). It is 1007 naming the word, at it, with "; did you mean <KEYWORD>?" when a
 * keyword is one edit away (STMT-19's rule). `E` stays when neither is a word (`select id from users 2`) or `Stop` is
 * a closing bracket (1009, src/parser/skip-statement.ts). Error path only: the walk back to the token before `Stop`
 * reads the tokens the parse read already (cached).
 */
export type UnexpectedWordError<Start, Stop, StopPlace extends TokenPlace, E extends DbtyperErrorShape> = Stop extends {
	kind: "key"
	value: ")" | "]"
}
	? E
	: Start extends [infer M extends ParserMonad]
		? TokenBefore<M, StopPlace["after"]> extends [infer _Rest extends ParserMonad, infer Found]
			? Found extends [infer Prev, infer PrevPlace extends TokenPlace]
				? NearClause<WordOf<Prev>> extends infer K extends string
					? [K] extends [never]
						? WordAt<Stop, StopPlace, E>
						: ErrorAt<SuggestWord<WordOf<Prev> & string, K>, PrevPlace>
					: E
				: WordAt<Stop, StopPlace, E>
			: E
		: SuggestedWordAt<Stop, StopPlace, E>

/**
 * ERR-23 where the statement's start is not at hand (`Start` `null`: the end of INSERT, UPDATE, DELETE): the word at
 * `Stop` when a clause keyword is one edit away (`values (1) retrning id`); else `E`, since the word at the stop may
 * not be the cause (an implicit alias before it can be).
 */
type SuggestedWordAt<Tok, Place extends TokenPlace, E extends DbtyperErrorShape> =
	NearClause<WordOf<Tok>> extends infer K extends string
		? [K] extends [never]
			? E
			: ErrorAt<SuggestWord<WordOf<Tok> & string, K>, Place>
		: E

/** The error for the word of token `Tok` at `Place`, or `E` when `Tok` is no word. */
type WordAt<Tok, Place extends TokenPlace, E extends DbtyperErrorShape> =
	WordOf<Tok> extends infer W extends string
		? [W] extends [never]
			? E
			: ErrorAt<SuggestWord<W, NearClause<W>>, Place>
		: E

type SuggestWord<W extends string, K extends string> = [K] extends [never]
	? FormatError<Errors["UNEXPECTED_TOKEN"], [W]>
	: FormatError<Errors["UNEXPECTED_TOKEN"], [`${W}; did you mean ${Uppercase<K>}?`]>

type NearClause<W> = W extends string ? ClosestName<W, SelectClauseKeywords> : never

/** The text of a word token (an identifier or a keyword starting with a letter), else `never`. */
type WordOf<Tok> = Tok extends { kind: "ident" | "key"; value: infer V extends string }
	? Lowercase<V> extends `${Letter}${string}`
		? V
		: never
	: never

type Letter =
	| "a"
	| "b"
	| "c"
	| "d"
	| "e"
	| "f"
	| "g"
	| "h"
	| "i"
	| "j"
	| "k"
	| "l"
	| "m"
	| "n"
	| "o"
	| "p"
	| "q"
	| "r"
	| "s"
	| "t"
	| "u"
	| "v"
	| "w"
	| "x"
	| "y"
	| "z"
	| "_"

/**
 * `[stream, [token, place]]` of the token before the one with the text `StopAfter` after it, walking from `M`; `null`
 * in the second slot when it is not found within {@link WalkLimit} tokens (a longer statement then names the word at
 * the stop).
 */
type TokenBefore<
	M extends ParserMonad,
	StopAfter extends string,
	Prev = null,
	N extends 0[] = [],
> = N["length"] extends WalkLimit
	? [M, null]
	: PeekToken<M> extends TokenEot
		? [M, null]
		: PeekToken<M, "after"> extends StopAfter
			? [M, Prev]
			: TokenBefore<SkipToken<M>, StopAfter, [PeekToken<M>, PeekToken<M, "place">], [...N, 0]>

/** Tokens walked at most (below TypeScript's limit of tail recursion). */
type WalkLimit = 500
