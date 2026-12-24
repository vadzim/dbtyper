import type { TokenText } from "./error-message-args.ts"
import type { DbtyperErrorShape, Errors, FormatError } from "../dbtyper-error.ts"
import type { ErrorAt, ParserMonad, PeekToken, SkipToken } from "../lexer/parser-monad.ts"
import type { NodeAt } from "./expression-place.ts"
import type { AsIdent, TokenIdent, TokenKey } from "../lexer/sql-lexer.ts"
import type { DbDialectOnlyError } from "../core/dialect.ts"
import type { AstCall, AstWindowCall, ExprParseEnv, ScalarExprAst, WindowSpecAst } from "./parse-expression-ast.ts"
import type { ParseOrScalarUntyped } from "./parse-expression-bool.ts"
import type { SkipFailedExpressionWithEnv } from "./skip-statement.ts"
import type { ParseWindowOrderByList, ParseWindowSpec } from "./parse-window-spec.ts"
import type { CallTail } from "./parse-function-call.ts"

/** What follows a call's arguments (split out of parse-function-call.ts): WITHIN GROUP (PGT-51), FILTER (FN-55), OVER. */

export type ParseOptionalOverClause<
	Tokens extends ParserMonad,
	FnName extends string,
	Args extends readonly (ScalarExprAst | { kind: "star" })[],
	Env extends ExprParseEnv,
	Tail extends CallTail = {},
> =
	AsIdent<PeekToken<Tokens>> extends TokenIdent<"within">
		? ParseWithinGroup<Tokens, Env> extends [
				infer RW extends ParserMonad,
				infer Terms,
				infer EnvW extends ExprParseEnv,
			]
			? Terms extends DbtyperErrorShape
				? SkipFailedExpressionWithEnv<RW, Terms, EnvW>
				: ParseFilterThenOver<RW, FnName, Args, EnvW, Tail & { within: Terms }>
			: never
		: ParseFilterThenOver<Tokens, FnName, Args, Env, Tail>

/**
 * PGT-51: `WITHIN GROUP (ORDER BY <terms>)` after an ordered-set aggregate's arguments (`Tokens` is at `WITHIN`).
 * Returns `[rest, terms or error, env]`; the call is checked with its terms (resolve-function.ts). PostgreSQL only.
 */
type ParseWithinGroup<Tokens extends ParserMonad, Env extends ExprParseEnv> =
	DbDialectOnlyError<Env["db"], "pg-within-group"> extends infer OnlyErr extends DbtyperErrorShape
		? SkipToken<Tokens> extends infer R0 extends ParserMonad // ERR-18 (#393): `▶within group◀`
			? [R0, ErrorAt<OnlyErr, PeekToken<Tokens, "place">, PeekToken<R0, "place">>, Env]
			: never
		: SkipToken<Tokens> extends infer R1 extends ParserMonad
			? PeekToken<R1> extends TokenKey<"group">
				? SkipToken<R1> extends infer R2 extends ParserMonad
					? PeekToken<R2> extends TokenKey<"(">
						? SkipToken<R2> extends infer R3 extends ParserMonad
							? PeekToken<R3> extends TokenKey<"order">
								? SkipToken<R3> extends infer R4 extends ParserMonad
									? PeekToken<R4> extends TokenKey<"by">
										? ParseWindowOrderByList<SkipToken<R4>, Env> extends [
												infer R5 extends ParserMonad,
												infer Terms,
												infer Env5 extends ExprParseEnv,
											]
											? Terms extends DbtyperErrorShape
												? [R5, Terms, Env5]
												: PeekToken<R5> extends TokenKey<")">
													? [SkipToken<R5>, Terms, Env5]
													: [R5, FormatError<Errors["EXPECTED_CLOSE_PAREN"], []>, Env5]
											: never
										: [R4, FormatError<Errors["EXPECTED_BY_AFTER_ORDER"], []>, Env]
									: never
								: [R3, FormatError<Errors["UNEXPECTED_TOKEN"], ["WITHIN GROUP"]>, Env]
							: never
						: [R2, FormatError<Errors["UNEXPECTED_TOKEN"], ["WITHIN GROUP"]>, Env]
					: never
				: [R1, FormatError<Errors["UNEXPECTED_TOKEN"], ["WITHIN GROUP"]>, Env]
			: never

type ParseFilterThenOver<
	Tokens extends ParserMonad,
	FnName extends string,
	Args extends readonly (ScalarExprAst | { kind: "star" })[],
	Env extends ExprParseEnv,
	Tail extends CallTail,
> =
	AsIdent<PeekToken<Tokens>> extends TokenIdent<"filter">
		? ParseFilterClause<Tokens, Env> extends [
				infer RF extends ParserMonad,
				infer Cond,
				infer EnvF extends ExprParseEnv,
			]
			? Cond extends DbtyperErrorShape
				? SkipFailedExpressionWithEnv<RF, Cond, EnvF>
				: ParseOverAfterFilter<RF, FnName, Args, EnvF, Tail & { filter: Cond }>
			: never
		: ParseOverAfterFilter<Tokens, FnName, Args, Env, Tail>

/** The call node: with its tail fields (an intersection only when there are some, so plain calls keep their shape). */
type CallNode<Node, Tail> = keyof Tail extends never ? Node : Node & Tail

type ParseOverAfterFilter<
	Tokens extends ParserMonad,
	FnName extends string,
	Args extends readonly (ScalarExprAst | { kind: "star" })[],
	Env extends ExprParseEnv,
	Tail extends CallTail,
> =
	PeekToken<Tokens> extends TokenKey<"over">
		? SkipToken<Tokens> extends infer R1 extends ParserMonad
			? "order" extends keyof Tail
				? SkipFailedExpressionWithEnv<R1, FormatError<Errors["AGGREGATE_ORDER_BY_IN_WINDOW_CALL"], []>, Env> // FN-54
				: "within" extends keyof Tail
					? SkipFailedExpressionWithEnv<
							R1,
							FormatError<Errors["ORDERED_SET_AGGREGATE_NEEDS_WITHIN_GROUP"], [FnName]>,
							Env
						> // PGT-51: WITHIN GROUP with OVER
					: PeekToken<R1> extends TokenKey<"(">
						? ParseWindowSpec<SkipToken<R1>, Env> extends [
								infer R2 extends ParserMonad,
								infer Spec,
								infer Env2 extends ExprParseEnv,
							]
							? Spec extends WindowSpecAst
								? [R2, CallNode<AstWindowCall<FnName, Args, Spec>, Tail>, Env2]
								: [R2, Spec, Env2]
							: never
						: PeekToken<R1> extends TokenIdent<infer W extends string>
							? // FN-31: `OVER w` uses the named window `w` as it is (checked when the SELECT's WINDOW clause is read)
								[
									SkipToken<R1>,
									CallNode<
										{
											kind: "window_function"
											name: FnName
											args: Args
											// #391, ERR-14: the window's name keeps its place in a text parsed again for an error
											over: NodeAt<
												{
													ref: W
													bare: true
													partition_by: readonly []
													order_by: readonly []
													frame: null
												},
												PeekToken<R1, "name">
											>
										},
										Tail
									>,
									Env,
								]
							: SkipFailedExpressionWithEnv<
									R1,
									FormatError<Errors["EXPECTED_OPEN_PAREN_AFTER_OVER"], []>,
									Env
								>
			: never
		: [Tokens, CallNode<AstCall<FnName, Args>, Tail>, Env]

/**
 * SQLT-51, FN-55: `FILTER (WHERE <expr>)` after an aggregate call. Returns `[rest, condition AST or error, env]`; the condition is checked with the call (resolve-function.ts) and does not change the result type.
 */
type ParseFilterClause<Tokens extends ParserMonad, Env extends ExprParseEnv> =
	SkipToken<Tokens> extends infer R1 extends ParserMonad
		? PeekToken<R1> extends TokenKey<"(">
			? SkipToken<R1> extends infer R2 extends ParserMonad
				? PeekToken<R2> extends TokenKey<"where">
					? ParseOrScalarUntyped<SkipToken<R2>, Env> extends [
							infer R3 extends ParserMonad,
							infer Cond,
							infer Env3 extends ExprParseEnv,
						]
						? Cond extends DbtyperErrorShape
							? [R3, Cond, Env3]
							: PeekToken<R3> extends TokenKey<")">
								? [SkipToken<R3>, Cond, Env3]
								: [R3, FormatError<Errors["EXPECTED_CLOSE_PAREN"], []>, Env3]
						: never
					: [R2, FormatError<Errors["UNEXPECTED_TOKEN"], [TokenText<PeekToken<R2>>]>, Env] // ERR-14: the token marked (#393)
				: never
			: [R1, FormatError<Errors["EXPECTED_OPEN_PAREN_AFTER_OVER"], []>, Env]
		: never
