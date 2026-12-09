import type { DbtyperErrorShape } from "../dbtyper-error.ts"
import type { DialectConstruct } from "../core/dialect-constructs.ts"
import type { ReadTokenFromString, TokenEot, TokenStreamHead } from "./sql-lexer.ts"

/**
 * One token of a piece (#267): the token, the piece text it was read from, the piece text after it and its
 * other-dialect tag. The text of the whole query at that point is the piece text, then the rest of the query.
 */
export type PieceEntry = [token: TokenStreamHead, from: string, rest: string, tag: DialectConstruct[]]

/**
 * The tokens of a piece of the text (the text between two spaces), or `null` where a token of the piece might read
 * past its end, so the piece is read from the whole text instead ({@link PieceBreaks}). A piece depends on its text and
 * the dialect only, so TypeScript reuses it wherever the same piece is written again (`not`, `null,`, `id`): the
 * lexer is no longer run once per position of every text. TypeSQL lexes the same way (cut, then one cached alias per
 * piece; MIT, `postgres/engine/lexer/lex.ts`).
 * - `--`, a backtick and `[` may start a comment or a quoted name that goes on past a space: the piece is not read.
 * - A lexer error (an unclosed string, quoted name, comment or `$$` string, a bad number or parameter) may be no error
 *   in the whole text, and its message quotes the text after it: the piece is not read.
 */
export type LexPiece<P extends string, Syntax extends string> = P extends `${string}${"--" | "`" | "["}${string}`
	? null
	: LexPieceLoop<`${P} `, Syntax, []>

type LexPieceLoop<S extends string, Syntax extends string, Acc extends PieceEntry[]> =
	ReadTokenFromString<S, Syntax> extends [
		infer Token extends TokenStreamHead,
		infer Rest extends string,
		...infer Tag extends DialectConstruct[],
	]
		? Token extends DbtyperErrorShape
			? null
			: Acc["length"] extends 190
				? null
				: Token extends TokenEot
					? Acc
					: PieceBreaks<Token, Rest> extends true
						? null
						: LexPieceLoop<Rest, Syntax, [...Acc, [Token, S, Rest, Tag]]>
		: null

/**
 * Tokens whose reader looks past a space: `at` reads the words after it (`at time zone`); at the end of a piece, a
 * string (strings written one after another are one string), `left` / `right` (a call when `(` follows) and `x` / `e`
 * (a blob or escape string when a quote follows).
 */
type PieceBreaks<Token, Rest extends string> = Token extends { value: "at" }
	? true
	: Rest extends ""
		? Token extends { kind: "string" } | { value: "left" | "right" | "x" | "e" }
			? true
			: false
		: false
