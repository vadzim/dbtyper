import type { IsCmpOrRow, NullTestOf } from "./parse-expression-row.ts"
import type { AstBinary, AstTruth, ExprParseEnv, ScalarExprAst } from "./parse-expression-ast.ts"
import type { DialectFact } from "../core/dialect.ts"
import type { DbtyperErrorShape, Errors, FormatError } from "../dbtyper-error.ts"
import type { ParserMonad, PeekToken, SkipToken } from "../lexer/parser-monad.ts"
import type { TokenIdent, TokenKey } from "../lexer/sql-lexer.ts"
import type { SkipFailedExpressionWithEnv } from "./skip-statement.ts"
import type { ParseOtherOpScalarUntyped } from "./parse-expression-other-op.ts"

/** `x IS …` (EXPR-12, CORE-2, SQLT-33): the IS tests after an operand, split out of parse-expression-relational.ts. */

export type ParseAfterIsUntyped<Tokens extends ParserMonad, L extends ScalarExprAst, Env extends ExprParseEnv> =
	PeekToken<Tokens> extends TokenKey<"not">
		? SkipToken<Tokens> extends infer R5 extends ParserMonad
			? PeekToken<R5> extends TokenKey<"null">
				? [SkipToken<R5>, NullTestOf<"is_not_null", L, Env>, Env]
				: TruthLeaf<PeekToken<R5>, Env, "is not"> extends infer T extends ScalarExprAst
					? [SkipToken<R5>, AstBinary<"is_cmp", L, T>, Env]
					: IsValueAllowed<PeekToken<R5>, Env> extends true
						? ParseIsValueOperand<R5, L, Env>
						: SkipFailedExpressionWithEnv<R5, FormatError<Errors["EXPECTED_NULL_AFTER_IS_NOT"], []>, Env>
			: never
		: PeekToken<Tokens> extends TokenKey<"null">
			? [SkipToken<Tokens>, NullTestOf<"is_null", L, Env>, Env]
			: TruthLeaf<PeekToken<Tokens>, Env, "is"> extends infer T extends ScalarExprAst
				? [SkipToken<Tokens>, AstBinary<"is_cmp", L, T>, Env]
				: IsValueAllowed<PeekToken<Tokens>, Env> extends true
					? ParseIsValueOperand<Tokens, L, Env>
					: SkipFailedExpressionWithEnv<Tokens, FormatError<Errors["EXPECTED_NULL_AFTER_IS"], []>, Env>

/**
 * CORE-27: `IS [NOT] TRUE | FALSE | UNKNOWN` where the dialect fact `isOperand` is "truth" (PostgreSQL): a null-safe
 * test, read as `is_cmp` against the literal (`UNKNOWN` as NULL); `Not` keeps 5002 / 5003 for a non-boolean operand.
 * `null` (no AST) for any other token or dialect.
 */
type TruthLeaf<T, Env extends ExprParseEnv, Not extends "is" | "is not"> =
	DialectFact<Env["db"], "isOperand"> extends "truth"
		? T extends TokenKey<"true">
			? AstTruth<"true", Not>
			: T extends TokenKey<"false">
				? AstTruth<"false", Not>
				: T extends TokenIdent<"unknown"> | TokenKey<"unknown">
					? AstTruth<"sql_null", Not>
					: null
		: null

/** `IS [NOT] DISTINCT FROM` is standard SQL (CORE-2, both dialects); a bare value after `IS [NOT]` is the `isOperand` dialect fact. */
type IsValueAllowed<Next, Env extends ExprParseEnv> =
	DialectFact<Env["db"], "isOperand"> extends "value" ? true : Next extends TokenKey<"distinct"> ? true : false

/** SQLT-33: `a IS [NOT] b` and `a IS [NOT] DISTINCT FROM b`: any value on the right; the result is never NULL. */
type ParseIsValueOperand<Tokens extends ParserMonad, L extends ScalarExprAst, Env extends ExprParseEnv> =
	PeekToken<Tokens> extends TokenKey<"distinct">
		? SkipToken<Tokens> extends infer R1 extends ParserMonad
			? PeekToken<R1> extends TokenKey<"from">
				? ParseIsRhs<SkipToken<R1>, L, Env>
				: SkipFailedExpressionWithEnv<R1, FormatError<Errors["EXPECTED_FROM_AFTER_IS_DISTINCT"], []>, Env>
			: never
		: ParseIsRhs<Tokens, L, Env>

type ParseIsRhs<Tokens extends ParserMonad, L extends ScalarExprAst, Env extends ExprParseEnv> =
	ParseOtherOpScalarUntyped<Tokens, Env> extends [
		infer R1 extends ParserMonad,
		infer Rhs,
		infer Env1 extends ExprParseEnv,
	]
		? Rhs extends DbtyperErrorShape
			? SkipFailedExpressionWithEnv<R1, Rhs, Env1>
			: IsCmpOrRow<R1, L, Rhs, Env1>
		: never

/**
 * EXPR-12, EXPR-10: `IS` binds looser than a comparison, IN, BETWEEN and LIKE (PostgreSQL's precedence), so
 * `id > 1 IS TRUE` is `(id > 1) IS TRUE` and `b IS TRUE IS NOT FALSE` chains left to right. Called after a predicate.
 */
export type IsAfterPredicate<Tokens extends ParserMonad, E, Env extends ExprParseEnv> =
	PeekToken<Tokens> extends TokenKey<"is">
		? E extends ScalarExprAst
			? ParseAfterIsUntyped<SkipToken<Tokens>, E, Env> extends [
					infer R extends ParserMonad,
					infer E2,
					infer Env2 extends ExprParseEnv,
				]
				? IsAfterPredicate<R, E2, Env2>
				: never
			: [Tokens, E, Env]
		: [Tokens, E, Env]
