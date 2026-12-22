import type { JsqlDatabaseShape } from "../core/jsql-shapes.ts"
import type { ParserMonad, PeekToken, SkipToken } from "../lexer/parser-monad.ts"
import type { IsParamProbeFound, ProbeBindingsOf } from "../core/param-probe.ts"
import type { BindOnceProbes } from "../core/param-probe-once.ts"
import type { FormatError, Errors, DbtyperErrorShape } from "../dbtyper-error.ts"
import type {
	EmptyExpressionParams,
	ExpressionParamsShape,
	ParseExpressionAST,
	ScalarExprAst,
} from "./parse-expression.ts"
import type { AggregateCallAt, AstContainsAggregateCall } from "./parse-select-grouped-aggregate.ts"
import type { ConditionEnvOf, ExprEnvOf } from "./parse-expression-ast.ts"
import type { ResolveExpressionAST } from "./resolve-expression.ts"
import type { ConditionProbeOr, IsConditionType } from "./resolve-operators.ts"
import type { WithErrorClause } from "./resolve-column-ref.ts"
import type { ViewReads } from "./parse-select-resolve.ts"
import type { ScopeMap } from "./parser-scope.ts"
import type { SkipFailedExpression } from "./skip-statement.ts"
import type { SqlTypeShape } from "../core/sql-type-shape.ts"
import type { AggregateErrorAt, ExpressionErrorAt } from "./expression-place.ts"
import type { NarrowTargets } from "./narrow-not-null.ts"
import type { GroupingContext, GroupingPlacementError, NoGroupingClause } from "./parse-select-grouping.ts"

/**
 * WHERE predicate: tuple `[rest, error | null]` (not monad-registered; use from statement parsers). With `Narrow`, a
 * valid condition gives `[rest, { reads, targets }]`, `targets` the columns it proves non-null (CORE-24, `NarrowTargets`;
 * read them with `ReadsOf` and `TargetsOf`). `Grp` (PGT-52, `GroupingContext`, `null` by default): a `grouping` call is 3419 in a WHERE, and in a HAVING when an argument is not a key; `"none"`: a
 * condition where the call never stands (JOIN ON, UPDATE / DELETE WHERE, ON CONFLICT), 3419 too.
 */
export type ParseWhereExpression<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape = EmptyExpressionParams,
	Clause extends string = "WHERE",
	Narrow extends boolean = false,
	Grp extends GroupingContext | null | "none" = null,
> = Grp extends "none"
	? // PGT-52 (#302): a condition where `grouping` never stands, checked only when the text names the word
		SkipToken<Tokens, "mentions grouping"> extends infer Tg extends ParserMonad
		? WhereExpression<Tg, Db, Scope, Params, Clause, Narrow, NoGroupingClause<PeekToken<Tg>>>
		: never
	: WhereExpression<Tokens, Db, Scope, Params, Clause, Narrow, Grp & (GroupingContext | null)>

type WhereExpression<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape,
	Clause extends string,
	Narrow extends boolean,
	Grp extends GroupingContext | null,
> =
	ParseExpressionAST<
		Tokens,
		Clause extends "HAVING" ? ExprEnvOf<Db, Params, Scope> : ConditionEnvOf<Db, Params, Scope>
	> extends [infer Rw extends ParserMonad, infer Ast, infer _UpdatedEnv]
		? Ast extends DbtyperErrorShape
			? SkipFailedExpression<Rw, Ast>
			: (
						Grp extends GroupingContext ? GroupingPlacementError<Db, Ast, Scope, Grp> : null
				  ) extends infer Ge extends DbtyperErrorShape
				? SkipFailedExpression<Rw, Ge> // PGT-52
				: AggregateInClause<Db, Ast, Clause> extends infer Agg extends DbtyperErrorShape
					? SkipFailedExpression<Rw, Agg>
					: ConditionError<Ast, Db, Scope, Params, Clause> extends infer E
						? E extends DbtyperErrorShape
							? ConditionProbes<E, Ast, Db, Scope, Params, Clause, E> extends infer Found
								? Found extends readonly unknown[]
									? ValidCondition<SkipToken<Rw, Found>, Ast, Db, Scope, Narrow>
									: Found extends DbtyperErrorShape
										? SkipFailedExpression<Rw, Found>
										: never
								: never
							: ValidCondition<Rw, Ast, Db, Scope, Narrow>
						: never
		: never

type ValidCondition<
	Rw extends ParserMonad,
	Ast,
	Db extends JsqlDatabaseShape,
	Scope extends ScopeMap,
	Narrow,
> = Narrow extends true
	? [Rw, { reads: ViewReads<Db, Ast, Scope>; targets: [NarrowTargets<Ast>] }]
	: [Rw, ViewReads<Db, Ast, Scope>] // null, but a CREATE VIEW's types read (#210)

/** #310: an aggregate call in a condition other than HAVING (WHERE, JOIN ON) is an error in both engines. */
type AggregateInClause<Db, Ast, Clause extends string> = Clause extends "HAVING"
	? null
	: Ast extends ScalarExprAst
		? AstContainsAggregateCall<Db, Ast> extends true
			? AggregateErrorAt<
					FormatError<Errors["AGGREGATE_NOT_ALLOWED_IN_CLAUSE"], [Clause]>,
					AggregateCallAt<Db, Ast>
				>
			: null
		: null

/** The error of the condition `Ast`, `null` for a valid one. */
type ConditionError<
	Ast,
	Db extends JsqlDatabaseShape,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape,
	Clause extends string,
> =
	ResolveExpressionAST<Ast, Db, Scope, Params> extends infer R
		? R extends DbtyperErrorShape
			? WithErrorClause<R, Clause>
			: R extends SqlTypeShape
				? IsConditionType<Db, R> extends true
					? null
					: // CORE-6 (#164): a parameter as the whole condition is a boolean; ERR-14: at the condition
						ExpressionErrorAt<
							ConditionProbeOr<Db, R, FormatError<Errors["EXPRESSION_MUST_BE_BOOLEAN"], [R["type"]]>>,
							Ast
						>
				: FormatError<Errors["EXPRESSION_MUST_BE_BOOLEAN"], ["unknown"]>
		: never

/**
 * #234, one pass (src/core/param-probe.ts): the condition found parameter types (`E`). When all of them belong to
 * parameters the text names once, the condition is checked again with them, until it finds no more: the pairs found
 * (the caller records them and goes on) or the error of the condition with its parameters typed. Otherwise `First`,
 * the error of the first check, which ends the round as before.
 */
type ConditionProbes<
	E,
	Ast,
	Db extends JsqlDatabaseShape,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape,
	Clause extends string,
	First,
	Acc extends readonly unknown[] = [],
> =
	BindOnceProbes<Params, E> extends infer Bound extends ExpressionParamsShape
		? ConditionError<Ast, Db, Scope, Bound, Clause> extends infer E2
			? E2 extends null
				? [...Acc, ...ProbeBindingsOf<E>]
				: IsParamProbeFound<E2> extends true
					? ConditionProbes<E2, Ast, Db, Scope, Bound, Clause, First, [...Acc, ...ProbeBindingsOf<E>]>
					: E2
			: never
		: First
