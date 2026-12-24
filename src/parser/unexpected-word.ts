// ERR-23: a word where the parser expects another keyword or clause is reported as that word, with the clause keyword
// one edit away suggested (ERR-Q12 B), not as a later problem such as STMT-9's "Expected semicolon after SELECT", which
// names the wrong cause. Error path only (ERR-21, P-12): nothing here runs for valid SQL.
import type {
	DbtyperErrorShape,
	ErrorPlace,
	Errors,
	FormatError,
	StatementPlace,
	TokenPlace,
	UnexpectedWordCodes,
} from "../dbtyper-error.ts"
import type { CreateParserMonad, ErrorAt, ParserMonad, PeekToken, SkipToken } from "../lexer/parser-monad.ts"
import type { TokenEot } from "../lexer/sql-lexer.ts"
import type { TokenKey } from "../lexer/sql-lexer.ts"
import type { AlphabeticallyFirst, ClosestName } from "./name-suggest.ts"
import type { SelectListEnd } from "./parse-select-correlated.ts"
import type { FromItemEndToken } from "./parse-select-from.ts"

/**
 * The keywords that can follow a SELECT's list or FROM items (a clause, a join, a set operation): the words the clause
 * parsers themselves stop at (`SelectListEnd`, `FromItemEndToken`) and `from`, so a new clause keyword there is
 * suggested without a list kept here. Words under 4 letters (`on`) never match ({@link ClosestName}). #400: a union
 * has no order a type may rely on (TypeScript 6 and 7 may list it differently), so when two words are one edit from the
 * misspelling the suggestion is the alphabetically first ({@link ClosestClause}), as SEL-9 and ERR-24 take the first
 * declared.
 */
type SelectClauseKeywords = KeyWord<SelectListEnd | FromItemEndToken | TokenKey<"from">>

/** The clause keyword one edit from word `W` (the alphabetically first of several), else `never`. */
type ClosestClause<W extends string> = AlphabeticallyFirst<NearEach<W, SelectClauseKeywords>>

type NearEach<W extends string, Keywords extends string> = Keywords extends string ? ClosestName<W, [Keywords]> : never

/** The text of the keyword tokens in `T` (punctuation and the end of the text give `never`). */
type KeyWord<T> = T extends TokenKey<infer W extends string> ? (W extends `${Letter}${string}` ? W : never) : never

/**
 * ERR-23: error `E` as the parser reported it, read again for the word that caused it. `E` is placed at the token the
 * parse stopped at and its code is one whose registry entry names `UNEXPECTED_TOKEN` in `didYouMean` (the end of a
 * statement, 1105; FROM after a SELECT list, 1106; the end of an UPDATE assignment, 1305; the `)` of a subquery, 4901).
 * The tokens of its statement `S` are read again up to that token: a word before it, read as an implicit alias, one
 * edit away from a clause keyword (`from users WHER id`, where the parse stops at `id`) is the unexpected word; else the
 * word at the stop is (`where id = 1 grup by`), when a keyword is one edit away from it. That is 1007 naming the word,
 * at it, with "; did you mean <KEYWORD>?" (STMT-19's rule). With no keyword near, `E` stays: a trailing word is 1105
 * (DML-6; the Checks of SCHEMA-9 and ERR-11 pin `create schema s extra` to it). `E` also stays when its token is not
 * found within {@link WalkLimit} tokens of the statement (or in its text at all: a DO body is parsed from a text of
 * its own). One place for every statement, so the parser keeps no statement start for it; applied where an error
 * becomes text or is returned (src/core/error-statement.ts).
 */
export type UnexpectedWordError<
	E extends DbtyperErrorShape,
	S,
	Syntax extends string,
> = E["__sql_parser_error_code__"] extends UnexpectedWordCodes
	? [E, S] extends [ErrorPlace<infer At extends string>, StatementPlace<infer StmtAt extends string>]
		? TokenBefore<CreateParserMonad<StmtAt, Syntax>, At> extends [infer Stop extends ParserMonad, infer Found]
			? PeekToken<Stop, "after"> extends At
				? Found extends [infer Prev, infer PrevPlace extends TokenPlace]
					? NearClause<WordOf<Prev>> extends infer K extends string
						? [K] extends [never]
							? WordAtStop<PeekToken<Stop>, PeekToken<Stop, "place">, E>
							: ErrorAt<SuggestWord<WordOf<Prev> & string, K>, PrevPlace>
						: E
					: WordAtStop<PeekToken<Stop>, PeekToken<Stop, "place">, E>
				: E
			: E
		: E
	: E

/** The error for the word of token `Tok` at `Place` when a clause keyword is one edit away from it, else `E`. */
type WordAtStop<Tok, Place extends TokenPlace, E extends DbtyperErrorShape> =
	NearClause<WordOf<Tok>> extends infer K extends string
		? [K] extends [never]
			? E
			: ErrorAt<SuggestWord<WordOf<Tok> & string, K>, Place>
		: E

/**
 * ERR-23 at a parser site that knows the words it expects (`Candidates`, the words its branch tests: SELECT after
 * UNION, FIRST or LAST after NULLS): the word of `Tok` at `Place` as 1007 with "; did you mean <WORD>?" when one of
 * them is one edit away (STMT-19's rule); else `E`, placed at `Place`. Built on the error branch only.
 */
export type ExpectedWordError<
	Tok,
	Place extends TokenPlace,
	Candidates extends readonly string[],
	E extends DbtyperErrorShape,
> =
	WordOf<Tok> extends infer W extends string
		? [W] extends [never]
			? ErrorAt<E, Place>
			: SuggestedWordError<W, ClosestName<W, Candidates>, Place, E>
		: ErrorAt<E, Place>

/** Word `W` at `Place` as 1007 suggesting `K`; `E` there when `K` is `never`. */
type SuggestedWordError<W extends string, K, Place extends TokenPlace, E extends DbtyperErrorShape> = [K] extends [
	never,
]
	? ErrorAt<E, Place>
	: K extends string
		? ErrorAt<SuggestWord<W, K>, Place>
		: ErrorAt<E, Place>

/** {@link ExpectedWordError} where a clause may start (`delete from users wher id = 1`, SQLite's 1309 at `wher`). */
export type ClauseWordError<Tok, Place extends TokenPlace, E extends DbtyperErrorShape> =
	WordOf<Tok> extends infer W extends string
		? [W] extends [never]
			? ErrorAt<E, Place>
			: SuggestedWordError<W, ClosestClause<W>, Place, E>
		: ErrorAt<E, Place>

type SuggestWord<W extends string, K extends string> = [K] extends [never]
	? FormatError<Errors["UNEXPECTED_TOKEN"], [W]>
	: FormatError<Errors["UNEXPECTED_TOKEN"], [`${W}; did you mean ${Uppercase<K>}?`]>

type NearClause<W> = W extends string ? ClosestClause<W> : never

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
 * `[stream, [token, place]]`, walking from `M`: the stream at the token with the text `StopAfter` after it, and the
 * token before it (`null` when there is none). Not found (the end of the text, or {@link WalkLimit} tokens walked): the
 * stream there and `null`.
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
