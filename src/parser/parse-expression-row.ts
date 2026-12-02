import type { AstBinary, AstCmp, AstRow, ExprParseEnv, ScalarCmpOp, ScalarExprAst } from "./parse-expression-ast.ts"
import type { DbtyperErrorShape, Errors, FormatError } from "../dbtyper-error.ts"
import type { ParserMonad, PeekToken, SkipToken } from "../lexer/parser-monad.ts"
import type { TokenKey } from "../lexer/sql-lexer.ts"
import type { SkipFailedExpressionWithEnv } from "./skip-statement.ts"
import type { ParseOrScalarUntyped } from "./parse-expression-bool.ts"
import type { NestedEnv } from "./parse-expression-paren.ts"

/**
 * #252: a row value `(a, b, …)`: after `(a,` the other items up to `)`. The row is an AST node of its own that only a
 * comparison with another row reads ({@link CmpOrRowCmp}); anywhere else it resolves to 2607.
 */
export type ParseRowItems<
	Tokens extends ParserMonad,
	Items extends readonly ScalarExprAst[],
	Env extends ExprParseEnv,
> =
	ParseOrScalarUntyped<Tokens, NestedEnv<Env>> extends [infer R1 extends ParserMonad, infer E, infer _Env1]
		? E extends DbtyperErrorShape
			? SkipFailedExpressionWithEnv<R1, E, Env>
			: E extends ScalarExprAst
				? PeekToken<R1> extends TokenKey<",">
					? ParseRowItems<SkipToken<R1>, readonly [...Items, E], Env>
					: PeekToken<R1> extends TokenKey<")">
						? [SkipToken<R1>, AstRow<readonly [...Items, E]>, Env]
						: SkipFailedExpressionWithEnv<R1, FormatError<Errors["EXPECTED_CLOSE_PAREN"], []>, Env>
				: never
		: never

/**
 * JSON-7: `ROW(a, b, …)` after `ROW`: the same node as `(a, b, …)`, also for one item and for none. Read only where an
 * expression is expected and `row` is a keyword, so no other query pays for it.
 */
export type ParseRowCtor<Tokens extends ParserMonad, Env extends ExprParseEnv> =
	PeekToken<Tokens> extends TokenKey<"(">
		? SkipToken<Tokens> extends infer R1 extends ParserMonad
			? PeekToken<R1> extends TokenKey<")">
				? [SkipToken<R1>, AstRow<readonly []>, Env]
				: ParseRowItems<R1, readonly [], Env>
			: never
		: SkipFailedExpressionWithEnv<Tokens, FormatError<Errors["UNEXPECTED_TOKEN"], ["ROW"]>, Env>

/**
 * `L op Rhs` after both operands: a comparison, or for two rows the comparison PostgreSQL makes of them
 * (https://www.postgresql.org/docs/current/functions-comparisons.html#ROW-WISE-COMPARISON): `=` every pair equal,
 * `<>` some pair different, `<` `<=` `>` `>=` element by element (`(a, b) < (c, d)` is `a < c OR (a = c AND b < d)`).
 * It is written with the existing nodes, so typing, nullability and narrowing need nothing new.
 */
export type CmpOrRowCmp<
	R extends ParserMonad,
	Op extends ScalarCmpOp,
	L extends ScalarExprAst,
	Rhs,
	Env extends ExprParseEnv,
> = [L, Rhs] extends [
	AstRow<infer Ls extends readonly ScalarExprAst[]>,
	AstRow<infer Rs extends readonly ScalarExprAst[]>,
]
	? Ls["length"] extends Rs["length"]
		? [R, RowCmp<Op, Ls, Rs>, Env]
		: SkipFailedExpressionWithEnv<
				R,
				FormatError<Errors["ROW_VALUES_DIFFER_IN_LENGTH"], [`${Ls["length"]}`, `${Rs["length"]}`]>,
				Env
			>
	: [R, AstCmp<Op, L, Rhs>, Env]

type RowCmp<Op extends ScalarCmpOp, Ls extends readonly ScalarExprAst[], Rs extends readonly ScalarExprAst[]> = [
	Ls,
	Rs,
] extends [
	readonly [infer L1 extends ScalarExprAst, ...infer LT extends readonly ScalarExprAst[]],
	readonly [infer R1 extends ScalarExprAst, ...infer RT extends readonly ScalarExprAst[]],
]
	? LT extends readonly []
		? AstCmp<Op, L1, R1>
		: Op extends "eq"
			? AstBinary<"and", AstCmp<"eq", L1, R1>, RowCmp<Op, LT, RT>>
			: Op extends "ne"
				? AstBinary<"or", AstCmp<"ne", L1, R1>, RowCmp<Op, LT, RT>>
				: AstBinary<
						"or",
						AstCmp<StrictOp<Op>, L1, R1>,
						AstBinary<"and", AstCmp<"eq", L1, R1>, RowCmp<Op, LT, RT>>
					>
	: never

/** The strict form of an ordering operator: earlier elements decide only when they differ. */
type StrictOp<Op extends ScalarCmpOp> = Op extends "le" ? "lt" : Op extends "ge" ? "gt" : Op
