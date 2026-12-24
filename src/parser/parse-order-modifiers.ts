import type { Errors, FormatError } from "../dbtyper-error.ts"
import type { ParserMonad, PeekToken, SkipToken } from "../lexer/parser-monad.ts"
import type { AsIdent, TokenIdent, TokenKey } from "../lexer/sql-lexer.ts"
import type { ExpectedWordError } from "./unexpected-word.ts"

/**
 * SEL-48: what may follow one ORDER BY term, in every place that has a term list (SELECT, set operation, OVER,
 * aggregate ORDER BY, FN-54): `ASC` or `DESC`, then `NULLS FIRST` or `NULLS LAST`. Returns
 * `[rest, "asc" | "desc" | null, error | null]`; `NULLS` with anything else after it is 1127. The null order never
 * changes a type, so it is read and dropped.
 */
export type ParseOrderModifiers<Tokens extends ParserMonad> =
	PeekToken<Tokens> extends TokenKey<"asc">
		? ParseNullsOrder<SkipToken<Tokens>, "asc">
		: PeekToken<Tokens> extends TokenKey<"desc">
			? ParseNullsOrder<SkipToken<Tokens>, "desc">
			: ParseNullsOrder<Tokens, null>

type ParseNullsOrder<Tokens extends ParserMonad, Dir extends "asc" | "desc" | null> =
	AsIdent<PeekToken<Tokens>> extends TokenIdent<"nulls">
		? SkipToken<Tokens> extends infer R1 extends ParserMonad
			? AsIdent<PeekToken<R1>> extends TokenIdent<"first" | "last"> | TokenKey<"first" | "last">
				? [SkipToken<R1>, Dir, null]
				: [
						R1,
						Dir,
						// ERR-23: `nulls frst` names the word, with FIRST suggested
						ExpectedWordError<
							PeekToken<R1>,
							PeekToken<R1, "place">,
							["first", "last"],
							FormatError<Errors["EXPECTED_FIRST_OR_LAST_AFTER_NULLS"], []>
						>,
					]
			: never
		: [Tokens, Dir, null]
