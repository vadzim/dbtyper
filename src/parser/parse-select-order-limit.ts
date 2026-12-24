import type { ParamDisplay, ParamProbeFound, ProbeKeyOf } from "../core/param-probe.ts"
import type { ProbesNamedOnce } from "../core/param-probe-once.ts"
import type { JsqlDatabaseShape } from "../core/jsql-shapes.ts"
import type { ErrorAt, PeekToken, SkipToken } from "../lexer/parser-monad.ts"
import type { TokenKey } from "../lexer/sql-lexer.ts"
import type { ParserMonad } from "../lexer/parser-monad.ts"
import type { FormatError, Errors, DbtyperErrorShape } from "../dbtyper-error.ts"
import type { ExprEnvOf, ExpressionParamsShape } from "./parse-expression-ast.ts"
import type { ParseExpressionAST } from "./parse-expression.ts"
import type { ResolveExpressionAST } from "./resolve-expression.ts"
import type { ScopeMap } from "./parser-scope.ts"
import type { WithErrorClause } from "./resolve-column-ref.ts"
import type { DbDialectOnlyError, DialectFact } from "../core/dialect.ts"
import type { SkipFailedExpression } from "./skip-statement.ts"
import type { ViewReads, MergeViewReads } from "./parse-select-user-types.ts"
import type { SqlInteger, SqlTypeShape } from "../core/sql-type-shape.ts"
import type { WindowDefs, WindowUsesError } from "./parse-select-window.ts"
import type { ParseOrderModifiers } from "./parse-order-modifiers.ts"
import type { GroupingContext, GroupingPlacementError } from "./parse-select-grouping.ts"

/**
 * Scalar `ORDER BY` / `LIMIT` / `OFFSET` value: any resolved expression (unlike `WHERE`, not restricted to `boolean`).
 * Its value: the user types and marks a CREATE VIEW's expression reads (`ViewReads`, #428: SQLite rejects a DROP COLUMN
 * of a column a view's LIMIT names), else `null`.
 */
type ParseOrderByScalarExpr<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape,
	Clause extends string = "ORDER BY",
> =
	ParseExpressionAST<Tokens, ExprEnvOf<Db, Params, Scope>> extends [
		infer Rw extends ParserMonad,
		infer Ast,
		infer _UpdatedEnv,
	]
		? Ast extends DbtyperErrorShape
			? SkipFailedExpression<Rw, Ast>
			: ResolveExpressionAST<Ast, Db, Scope, Params> extends infer R
				? R extends DbtyperErrorShape
					? SkipFailedExpression<Rw, WithErrorClause<R, Clause>>
					: R extends SqlTypeShape
						? R["type"] extends "param-probe"
							? Clause extends "LIMIT" | "OFFSET"
								? LimitProbe<Rw, Params, ProbeKeyOf<R>>
								: [Rw, null]
							: [Rw, ViewReads<Db, Ast, Scope>]
						: SkipFailedExpression<Rw, never>
				: never
		: never

/**
 * CORE-6: a parameter as the whole LIMIT / OFFSET is an integer. #234, one pass (src/core/param-probe.ts): a parameter
 * the text names once is recorded on the token stream and the parse goes on (with the integer type the clause is
 * valid, there is nothing to check again); another one ends the round as before.
 */
type LimitProbe<Rw extends ParserMonad, Params extends ExpressionParamsShape, K extends string | number> =
	ProbesNamedOnce<Params, readonly [readonly [K, SqlInteger]]> extends true
		? [SkipToken<Rw, readonly [readonly [K, SqlInteger]]>, null]
		: SkipFailedExpression<Rw, ParamProbeFound<K, SqlInteger>>

/** `LIMIT <expr>`, or PostgreSQL's `LIMIT ALL` (PGT-23; the dialect phrase `limit all` rejects it in other chains). */
type ParseLimitValue<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape,
> =
	PeekToken<Tokens> extends TokenKey<"all">
		? [SkipToken<Tokens>, null]
		: ParseOrderByScalarExpr<Tokens, Db, Scope, Params, "LIMIT">

/** SEL-31: a bare identifier that names an output column is that output column (no scope resolution). */
type ParseOrderByTermExpr<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape,
	OutNames extends string,
	Wins extends WindowDefs,
	Grp extends GroupingContext | null,
> =
	ParseExpressionAST<Tokens, ExprEnvOf<Db, Params, Scope>> extends [
		infer Rw extends ParserMonad,
		infer Ast,
		infer _UpdatedEnv,
	]
		? Ast extends DbtyperErrorShape
			? SkipFailedExpression<Rw, Ast>
			: Ast extends { kind: "col"; parts: readonly [infer _N extends OutNames] }
				? [Rw, null]
				: Ast extends { kind: "param" | "positional-param" }
					? SkipFailedExpression<Rw, OrderByParamError<Ast, Db>> // SEL-41
					: (
								Grp extends GroupingContext ? GroupingPlacementError<Db, Ast, Scope, Grp> : null
						  ) extends infer Ge extends DbtyperErrorShape
						? SkipFailedExpression<Rw, Ge> // PGT-52
						: ResolveExpressionAST<Ast, Db, Scope, Params> extends infer R
							? R extends DbtyperErrorShape
								? SkipFailedExpression<Rw, WithErrorClause<R, "ORDER BY">>
								: R extends SqlTypeShape
									? WindowUsesError<Ast, Wins, Db> extends infer Ue extends DbtyperErrorShape
										? SkipFailedExpression<Rw, Ue> // FN-32, FN-33: `ORDER BY rank() OVER w`
										: [Rw, ViewReads<Db, Ast, Scope>] // null, but a CREATE VIEW's types read (#212)
									: SkipFailedExpression<Rw, never>
							: never
		: never

/** SEL-41: `ORDER BY :col` sorts by the parameter's value, a constant: 2514 points to the CASE idiom. */
type OrderByParamError<Ast, Db> = FormatError<
	Errors["PARAMETER_IN_ORDER_BY"],
	[
		Ast extends { kind: "param"; name: infer N extends string }
			? ParamDisplay<N>
			: Ast extends { kind: "positional-param"; index: infer I extends number }
				? ParamDisplay<I, DialectFact<Db, "positionalParamSign">>
				: never,
	]
>

type ParseOrderByOneTerm<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape,
	OutNames extends string,
	Wins extends WindowDefs,
	Grp extends GroupingContext | null,
> =
	ParseOrderByTermExpr<Tokens, Db, Scope, Params, OutNames, Wins, Grp> extends [
		infer R1 extends ParserMonad,
		infer E1,
	]
		? E1 extends DbtyperErrorShape
			? SkipFailedExpression<R1, E1>
			: ParseOrderModifiers<R1> extends [infer R2 extends ParserMonad, infer _Dir, infer Err]
				? Err extends DbtyperErrorShape
					? SkipFailedExpression<R2, Err>
					: [R2, E1]
				: never
		: never

type ParseOrderByTerms<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape,
	OutNames extends string,
	Wins extends WindowDefs,
	Grp extends GroupingContext | null,
> =
	ParseOrderByOneTerm<Tokens, Db, Scope, Params, OutNames, Wins, Grp> extends [infer R1 extends ParserMonad, infer E1]
		? E1 extends DbtyperErrorShape
			? SkipFailedExpression<R1, E1>
			: PeekToken<R1> extends TokenKey<",">
				? ParseOrderByTerms<SkipToken<R1>, Db, Scope, Params, OutNames, Wins, Grp> extends [
						infer R2 extends ParserMonad,
						infer E2,
					]
					? E2 extends DbtyperErrorShape
						? [R2, E2]
						: [R2, MergeViewReads<E1, E2>]
					: never
				: [R1, E1]
		: never

type ParseOrderByAfterOrderKw<
	R1 extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape,
	OutNames extends string,
	Wins extends WindowDefs,
	Grp extends GroupingContext | null,
> =
	PeekToken<R1> extends TokenKey<"by">
		? ParseOrderByTerms<SkipToken<R1>, Db, Scope, Params, OutNames, Wins, Grp>
		: SkipFailedExpression<R1, FormatError<Errors["EXPECTED_BY_AFTER_ORDER"], []>> // ERR-14: at the word read for BY (#393)

export type ParseOptionalOrderByTokens<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape,
	OutNames extends string,
	Wins extends WindowDefs = {},
	Grp extends GroupingContext | null = null,
> =
	PeekToken<Tokens> extends TokenKey<"order">
		? ParseOrderByAfterOrderKw<SkipToken<Tokens>, Db, Scope, Params, OutNames, Wins, Grp>
		: [Tokens, null]

type LimitExprThenOptionalOffset<
	Rl1 extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape,
> =
	PeekToken<Rl1> extends TokenKey<"offset">
		? SkipToken<Rl1> extends infer Ro0 extends ParserMonad
			? ParseOrderByScalarExpr<Ro0, Db, Scope, Params, "OFFSET"> extends [infer Ro1 extends ParserMonad, infer Oe]
				? Oe extends DbtyperErrorShape
					? SkipFailedExpression<Ro1, Oe>
					: [Ro1, Oe]
				: never
			: never
		: PeekToken<Rl1> extends TokenKey<",">
			? DialectFact<Db, "limitComma"> extends true
				? SkipToken<Rl1> extends infer Rc extends ParserMonad
					? ParseOrderByScalarExpr<Rc, Db, Scope, Params, "LIMIT"> extends [
							infer Rc1 extends ParserMonad,
							infer Ce,
						]
						? Ce extends DbtyperErrorShape
							? SkipFailedExpression<Rc1, Ce>
							: [Rc1, Ce]
						: never
					: never
				: DbDialectOnlyError<Db, "sqlite-limit-comma"> extends infer E extends DbtyperErrorShape
					? SkipFailedExpression<Rl1, ErrorAt<E, PeekToken<Rl1, "place">>> // PGT-38; ERR-18 (#393): at the `,`
					: [Rl1, null]
			: [Rl1, null]

/** After `OFFSET` expr: optional `LIMIT` expr (PostgreSQL allows `OFFSET … LIMIT …`). */
type OffsetExprThenOptionalLimit<
	Ro1 extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape,
> =
	PeekToken<Ro1> extends TokenKey<"limit">
		? SkipToken<Ro1> extends infer Rl0 extends ParserMonad
			? ParseLimitValue<Rl0, Db, Scope, Params> extends [infer Rl1 extends ParserMonad, infer Le]
				? Le extends DbtyperErrorShape
					? SkipFailedExpression<Rl1, Le>
					: [Rl1, Le]
				: never
			: never
		: [Ro1, null]

type ExpectRowOrRowsThenOnly<Tokens extends ParserMonad> =
	PeekToken<Tokens> extends TokenKey<"rows">
		? SkipToken<Tokens> extends infer R1 extends ParserMonad
			? PeekToken<R1> extends TokenKey<"only">
				? [SkipToken<R1>, null]
				: SkipFailedExpression<R1, FormatError<Errors["EXPECTED_ONLY_AFTER_FETCH_ROWS"], []>>
			: never
		: PeekToken<Tokens> extends TokenKey<"row">
			? SkipToken<Tokens> extends infer R1 extends ParserMonad
				? PeekToken<R1> extends TokenKey<"only">
					? [SkipToken<R1>, null]
					: SkipFailedExpression<R1, FormatError<Errors["EXPECTED_ONLY_AFTER_FETCH_ROW"], []>>
				: never
			: SkipFailedExpression<Tokens, FormatError<Errors["EXPECTED_ROW_OR_ROWS_IN_FETCH"], []>>

type ParseFetchFirstAfterFetchKw<
	R1 extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape,
> =
	PeekToken<R1> extends TokenKey<"first">
		? SkipToken<R1> extends infer R2 extends ParserMonad
			? ParseOrderByScalarExpr<R2, Db, Scope, Params, "FETCH"> extends [infer R3 extends ParserMonad, infer E]
				? E extends DbtyperErrorShape
					? SkipFailedExpression<R3, E>
					: ExpectRowOrRowsThenOnly<R3> extends [infer R4 extends ParserMonad, infer E4]
						? [R4, E4 extends DbtyperErrorShape ? E4 : E]
						: never
				: never
			: never
		: PeekToken<R1> extends TokenKey<"next">
			? SkipToken<R1> extends infer R2 extends ParserMonad
				? ParseOrderByScalarExpr<R2, Db, Scope, Params, "FETCH"> extends [infer R3 extends ParserMonad, infer E]
					? E extends DbtyperErrorShape
						? SkipFailedExpression<R3, E>
						: ExpectRowOrRowsThenOnly<R3> extends [infer R4 extends ParserMonad, infer E4]
							? [R4, E4 extends DbtyperErrorShape ? E4 : E]
							: never
					: never
				: never
			: SkipFailedExpression<R1, FormatError<Errors["EXPECTED_FIRST_OR_NEXT_AFTER_FETCH"], []>>

/** The reads `E` of a paging block's first expression and `E2` of the rest (its error, if any, wins; #428). */
type PagingReads<E, E2> = E2 extends DbtyperErrorShape ? E2 : MergeViewReads<E, E2>

/**
 * Optional `LIMIT …` / `OFFSET …` / `FETCH FIRST|NEXT … ROW(S) ONLY` (single paging block): `[Tokens, reads]` (the
 * `ViewReads` of its expressions, `null`: none) or `[Tokens, error]`.
 */
export type ParseOptionalPagingTokens<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape,
> =
	PeekToken<Tokens> extends TokenKey<"limit">
		? SkipToken<Tokens> extends infer Rl0 extends ParserMonad
			? ParseLimitValue<Rl0, Db, Scope, Params> extends [infer Rl1 extends ParserMonad, infer Le]
				? Le extends DbtyperErrorShape
					? SkipFailedExpression<Rl1, Le>
					: LimitExprThenOptionalOffset<Rl1, Db, Scope, Params> extends [
								infer Rl2 extends ParserMonad,
								infer E2,
						  ]
						? [Rl2, PagingReads<Le, E2>]
						: never
				: never
			: never
		: PeekToken<Tokens> extends TokenKey<"offset">
			? DbDialectOnlyError<Db, "pg-offset-without-limit"> extends infer E extends DbtyperErrorShape
				? SkipFailedExpression<Tokens, ErrorAt<E, PeekToken<Tokens, "place">>> // SQLT-37 (#436): at the `OFFSET`
				: SkipToken<Tokens> extends infer Ro0 extends ParserMonad
					? ParseOrderByScalarExpr<Ro0, Db, Scope, Params, "OFFSET"> extends [
							infer Ro1 extends ParserMonad,
							infer Oe,
						]
						? Oe extends DbtyperErrorShape
							? SkipFailedExpression<Ro1, Oe>
							: OffsetExprThenOptionalLimit<Ro1, Db, Scope, Params> extends [
										infer Ro2 extends ParserMonad,
										infer E2,
								  ]
								? [Ro2, PagingReads<Oe, E2>]
								: never
						: never
					: never
			: PeekToken<Tokens> extends TokenKey<"fetch">
				? ParseFetchFirstAfterFetchKw<SkipToken<Tokens>, Db, Scope, Params>
				: [Tokens, null]
