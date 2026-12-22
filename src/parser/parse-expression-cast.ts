import type { AstCast, ExprParseEnv, ScalarExprAst } from "./parse-expression-ast.ts"
import type { DbtyperErrorShape, Errors, FormatError } from "../dbtyper-error.ts"
import type { ParserMonad, PeekToken, SkipToken } from "../lexer/parser-monad.ts"
import type { TokenKey } from "../lexer/sql-lexer.ts"
import type { SkipFailedExpression, SkipFailedExpressionWithEnv } from "./skip-statement.ts"
import type { ParseSqlTypeNameWords } from "./parse-sql-type-words.ts"
import type { ParseOrScalarUntyped } from "./parse-expression-bool.ts"

/** True when `C` has exactly one own key (one projected column). */
export type SingleProjectionColumn<C extends Record<string, unknown>> = [keyof C] extends [never]
	? false // #393: no column (`select from t`) is not one column (it gave `never`)
	: keyof C extends infer A
		? A extends keyof C
			? { [B in keyof C]: B extends A ? 1 : 0 }[keyof C] extends 1
				? true
				: false
			: false
		: false

export type ParseCastKeywordOperand<Tokens extends ParserMonad, Env extends ExprParseEnv> =
	PeekToken<Tokens> extends TokenKey<"cast">
		? SkipToken<Tokens> extends infer R0 extends ParserMonad
			? PeekToken<R0> extends TokenKey<"(">
				? SkipToken<R0> extends infer R1 extends ParserMonad
					? ParseOrScalarUntyped<R1, Env> extends [
							infer R2 extends ParserMonad,
							infer Inner,
							infer Env2 extends ExprParseEnv,
						]
						? CastAfterOperand<R2, Inner, Env, Env2>
						: never
					: never
				: SkipFailedExpressionWithEnv<R0, FormatError<Errors["EXPECTED_OPEN_PAREN_AFTER_CAST"], []>, Env>
			: never
		: never

/** `CAST(<Inner> AS type)` after the operand (split out of {@link ParseCastKeywordOperand}: nesting depth, #235). */
type CastAfterOperand<
	R2 extends ParserMonad,
	Inner,
	Env extends ExprParseEnv,
	Env2 extends ExprParseEnv,
> = Inner extends DbtyperErrorShape
	? SkipFailedExpressionWithEnv<R2, Inner, Env2>
	: Inner extends ScalarExprAst
		? PeekToken<R2> extends TokenKey<"as">
			? SkipToken<R2> extends infer R3 extends ParserMonad
				? ParseSqlTypeNameWords<R3, Env["db"]> extends [infer R4 extends ParserMonad, infer Parts]
					? CastAfterTypeName<R4, Inner, Parts, Env2>
					: never
				: never
			: SkipFailedExpressionWithEnv<R2, FormatError<Errors["EXPECTED_AS_IN_CAST"], []>, Env2>
		: never

/** `CAST(<Inner> AS <Parts>` before the closing parenthesis. */
type CastAfterTypeName<
	R4 extends ParserMonad,
	Inner extends ScalarExprAst,
	Parts,
	Env2 extends ExprParseEnv,
> = Parts extends DbtyperErrorShape
	? SkipFailedExpressionWithEnv<R4, Parts, Env2>
	: Parts extends readonly []
		? SkipFailedExpressionWithEnv<R4, FormatError<Errors["EXPECTED_TYPE_NAME"], ["after CAST ... AS"]>, Env2>
		: Parts extends readonly string[]
			? PeekToken<R4> extends infer TokCl
				? SkipToken<R4> extends infer R5 extends ParserMonad
					? TokCl extends TokenKey<")">
						? [R5, { kind: "sql_cast"; expr: Inner; type_parts: Parts }, Env2]
						: [R5, FormatError<Errors["EXPECTED_CLOSE_PAREN_AFTER_CAST_TYPE"], []>, Env2]
					: never
				: never
			: never

/** `expr::type`, repeated (`x::text::int`); the type name is read by the shared type-name parser (parse-sql-type-words.ts). */
export type ParsePgCastSuffixTail<Tokens extends ParserMonad, Acc extends ScalarExprAst, Db> =
	PeekToken<Tokens> extends TokenKey<"::">
		? SkipToken<Tokens> extends infer R0 extends ParserMonad
			? ParseSqlTypeNameWords<R0, Db> extends [infer R1 extends ParserMonad, infer Parts]
				? Parts extends DbtyperErrorShape
					? SkipFailedExpression<R1, Parts>
					: Parts extends readonly []
						? SkipFailedExpression<R1, FormatError<Errors["EXPECTED_TYPE_NAME"], ["after ::"]>>
						: Parts extends readonly string[]
							? ParsePgCastSuffixTail<R1, AstCast<"pg_cast", Acc, Parts>, Db>
							: never
				: never
			: never
		: [Tokens, Acc]

/**
 * #393: the outcome of {@link ParsePgCastSuffixTail} when it is an error (`[stream, error]`), with the expression
 * environment, for a caller that reads a cast expression: the error goes on as the operand's (a bad type name,
 * `id::numeric(10 from t`); it was read as no match and the caller returned `never`.
 */
export type PgCastFailed<Result, Env> = Result extends [infer R extends ParserMonad, infer E extends DbtyperErrorShape]
	? [R, E, Env]
	: never
