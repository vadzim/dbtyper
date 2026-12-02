import type { IsCmpOrRow, NullTestOf } from "./parse-expression-row.ts"
import type { AstBoolTest, ExprParseEnv, ScalarExprAst } from "./parse-expression-ast.ts"
import type { DbDialectOnlyError, DialectFact } from "../core/dialect.ts"
import type { DbtyperErrorShape, Errors, FormatError } from "../dbtyper-error.ts"
import type { ParserMonad, PeekToken, SkipToken } from "../lexer/parser-monad.ts"
import type { AsIdent, TokenIdent, TokenKey } from "../lexer/sql-lexer.ts"
import type { SkipFailedExpressionWithEnv } from "./skip-statement.ts"
import type { ParseOtherOpScalarUntyped } from "./parse-expression-other-op.ts"

/** `x IS …` (EXPR-12, CORE-2, SQLT-33, EXPR-34): the IS tests after an operand, split out of parse-expression-relational.ts. */

export type ParseAfterIsUntyped<Tokens extends ParserMonad, L extends ScalarExprAst, Env extends ExprParseEnv> =
	PeekToken<Tokens> extends TokenKey<"not">
		? SkipToken<Tokens> extends infer R5 extends ParserMonad
			? BoolTestWord<PeekToken<R5>> extends infer W extends string
				? W extends ""
					? AfterIsNot<R5, L, Env>
					: ParseBoolTest<R5, L, W, true, Env>
				: never
			: never
		: BoolTestWord<PeekToken<Tokens>> extends infer W extends string
			? W extends ""
				? AfterIs<Tokens, L, Env>
				: ParseBoolTest<Tokens, L, W, false, Env>
			: never

type AfterIsNot<R5 extends ParserMonad, L extends ScalarExprAst, Env extends ExprParseEnv> =
	PeekToken<R5> extends TokenKey<"null">
		? [SkipToken<R5>, NullTestOf<"is_not_null", L, Env>, Env]
		: IsValueAllowed<PeekToken<R5>, Env> extends true
			? ParseIsValueOperand<R5, L, Env>
			: SkipFailedExpressionWithEnv<R5, FormatError<Errors["EXPECTED_NULL_AFTER_IS_NOT"], []>, Env>

type AfterIs<Tokens extends ParserMonad, L extends ScalarExprAst, Env extends ExprParseEnv> =
	PeekToken<Tokens> extends TokenKey<"null">
		? [SkipToken<Tokens>, NullTestOf<"is_null", L, Env>, Env]
		: IsValueAllowed<PeekToken<Tokens>, Env> extends true
			? ParseIsValueOperand<Tokens, L, Env>
			: SkipFailedExpressionWithEnv<Tokens, FormatError<Errors["EXPECTED_NULL_AFTER_IS"], []>, Env>

/** EXPR-34: the word after `IS [NOT]` of a truth test (`""` for anything else); a quoted `"unknown"` is a column (the lexer tags the bare word). */
type BoolTestWord<T> =
	T extends TokenKey<"true" | "false">
		? T extends TokenKey<infer W extends string>
			? W
			: ""
		: AsIdent<T> extends TokenIdent<"unknown">
			? T extends { bare: true }
				? "unknown"
				: ""
			: ""

/** EXPR-34: `x IS [NOT] TRUE|FALSE|UNKNOWN` at the word (UNKNOWN is PostgreSQL-only, EXPR-Q9 A, SQLT-53). */
type ParseBoolTest<
	Tokens extends ParserMonad,
	L extends ScalarExprAst,
	Word extends string,
	Negated extends boolean,
	Env extends ExprParseEnv,
> = Word extends "unknown"
	? DbDialectOnlyError<Env["db"], "pg-is-unknown"> extends infer OnlyErr extends DbtyperErrorShape
		? SkipFailedExpressionWithEnv<SkipToken<Tokens>, OnlyErr, Env>
		: [SkipToken<Tokens>, AstBoolTest<L, Word, Negated>, Env]
	: [SkipToken<Tokens>, AstBoolTest<L, Word, Negated>, Env]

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
 * EXPR-34, EXPR-10: `IS` binds looser than a comparison, IN, BETWEEN and LIKE (PostgreSQL's precedence), so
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
