// Postfixes of an operand: `[i]` subscripts (PGT-38), COLLATE and AT TIME ZONE (#250).
import type { AstArrayIndex, ExprParseEnv, ScalarExprAst } from "./parse-expression-ast.ts"
import type { DbtyperErrorShape, Errors, FormatError } from "../dbtyper-error.ts"
import type { ErrorAt, ParserMonad, PeekToken, SkipToken } from "../lexer/parser-monad.ts"
import type { AsIdent, TokenIdent, TokenKey } from "../lexer/sql-lexer.ts"
import type { BracketErrorOr, SkipFailedExpressionWithEnv } from "./skip-statement.ts"
import type { ParseOrScalarUntyped } from "./parse-expression-bool.ts"
import type { ParseAtTimeZone } from "./parse-expression-at-time-zone.ts"

export type ParsePostfixArrayIndexTail<
	Tokens extends ParserMonad,
	Acc extends ScalarExprAst,
	Env extends ExprParseEnv,
> =
	PeekToken<Tokens> extends TokenKey<"[">
		? SkipToken<Tokens> extends infer Ri extends ParserMonad
			? ParseOrScalarUntyped<Ri, Env> extends [
					infer Rj extends ParserMonad,
					infer Idx,
					infer EnvIdx extends ExprParseEnv,
				]
				? Idx extends DbtyperErrorShape
					? SkipFailedExpressionWithEnv<Rj, Idx, EnvIdx>
					: Idx extends ScalarExprAst
						? PeekToken<Rj> extends TokenKey<"]">
							? ParsePostfixArrayIndexTail<SkipToken<Rj>, AstArrayIndex<Acc, Idx>, EnvIdx>
							: SkipFailedExpressionWithEnv<
									Rj,
									// ERR-17, FN-59 (#390): a `[` never closed in its statement is 1008 at it; else 4700 at the token met (ERR-14)
									BracketErrorOr<
										PeekToken<Tokens, "stream">,
										ErrorAt<
											FormatError<Errors["EXPECTED_CLOSE_BRACKET_AFTER_ARRAY_SUBSCRIPT"], []>,
											PeekToken<Rj, "place">
										>
									>,
									EnvIdx
								>
						: never
				: never
			: never
		: ParsePostfixWordTail<Tokens, Acc, Env>

/**
 * `<expr> COLLATE <name>` (name: identifier or quoted identifier): a postfix that keeps the operand's type, so it is
 * read and dropped. May repeat (`x COLLATE a COLLATE b`). Also `AT TIME ZONE` / `AT LOCAL` (#250), which bind as
 * tightly ({@link ParseAtTimeZone}).
 */
export type ParsePostfixWordTail<Tokens extends ParserMonad, Acc extends ScalarExprAst, Env extends ExprParseEnv> =
	PeekToken<Tokens> extends TokenIdent<"collate">
		? SkipToken<Tokens> extends infer R1 extends ParserMonad
			? AsIdent<PeekToken<R1>> extends TokenIdent<string>
				? ParsePostfixWordTail<SkipToken<R1>, Acc, Env>
				: SkipFailedExpressionWithEnv<R1, FormatError<Errors["EXPECTED_COLLATION_NAME"], []>, Env>
			: never
		: PeekToken<Tokens> extends TokenKey<"at time zone" | "at local">
			? ParseAtTimeZone<Tokens, Acc, Env> extends [
					infer R2 extends ParserMonad,
					infer A2,
					infer Env2 extends ExprParseEnv,
				]
				? A2 extends ScalarExprAst
					? ParsePostfixWordTail<R2, A2, Env2>
					: [R2, A2, Env2]
				: never
			: [Tokens, Acc, Env]

/** A token that starts a postfix of {@link ParsePostfixWordTail}: the one list of them (#281). */
export type PostfixWordToken = TokenIdent<"collate"> | TokenKey<"at time zone" | "at local">
