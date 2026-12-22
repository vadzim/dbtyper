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
 * The places a condition stands, one data row each (#396): `name` is the clause errors cite; `narrow`: a valid
 * condition gives `[rest, { reads, targets }]`, `targets` the columns its top-level tests prove non-null (CORE-24,
 * `NarrowTargets`; read them with `ReadsOf` and `TargetsOf`); `aggregates`: aggregate calls may stand (HAVING), else
 * 3404 (#310); `grouping` (PGT-52): `"select"`, a `grouping` call is checked against the `Grp` the SELECT passes (3419 in a
 * WHERE, and in a HAVING when an argument is not a key); `"never"`, the call never stands there, 3419 too.
 */
export interface ConditionClauses {
	"SELECT WHERE": { name: "WHERE"; narrow: true; aggregates: false; grouping: "select" }
	HAVING: { name: "HAVING"; narrow: true; aggregates: true; grouping: "select" }
	"HAVING without GROUP BY": { name: "HAVING"; narrow: false; aggregates: true; grouping: "select" }
	/** UPDATE and DELETE (CORE-29). */
	"DML WHERE": { name: "WHERE"; narrow: true; aggregates: false; grouping: "never" }
	/** SQLT-40: a partial-index conflict target, and DO UPDATE's WHERE. */
	"ON CONFLICT WHERE": { name: "WHERE"; narrow: false; aggregates: false; grouping: "never" }
	"inner JOIN ON": { name: "JOIN ON"; narrow: true; aggregates: false; grouping: "never" }
	"outer JOIN ON": { name: "JOIN ON"; narrow: false; aggregates: false; grouping: "never" }
}

/** A row of {@link ConditionClauses}. */
type ConditionClause = { name: string; narrow: boolean; aggregates: boolean; grouping: "select" | "never" }

// The fields a row is matched on, named at top level: a pattern written inline in a generic alias is instantiated with it
type NoGrouping = { grouping: "never" }
type Aggregating = { aggregates: true }
type Narrowing = { narrow: true }

/**
 * A condition of clause `C` (a row of {@link ConditionClauses}, e.g. `ConditionClauses["DML WHERE"]`): tuple
 * `[rest, error | null]` (not monad-registered; use from statement parsers). `Grp` (`GroupingContext`, `null` when the
 * text never names `grouping`) only for a `"select"` row. The row is passed itself, not its key, and its fields are read
 * by matching it: a key lookup or `C["field"]` costs an instantiation at each use (#396, measured with bench:query);
 * `C["name"]` stands only on error paths.
 */
export type ParseWhereExpression<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape,
	C extends ConditionClause,
	Grp extends GroupingContext | null = null,
> = C extends NoGrouping
	? // PGT-52 (#302): a condition where `grouping` never stands, checked only when the text names the word
		SkipToken<Tokens, "mentions grouping"> extends infer Tg extends ParserMonad
		? WhereExpression<Tg, Db, Scope, Params, C, NoGroupingClause<PeekToken<Tg>>>
		: never
	: WhereExpression<Tokens, Db, Scope, Params, C, Grp>

type WhereExpression<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape,
	C extends ConditionClause,
	Grp extends GroupingContext | null,
> =
	ParseExpressionAST<
		Tokens,
		C extends Aggregating ? ExprEnvOf<Db, Params, Scope> : ConditionEnvOf<Db, Params, Scope>
	> extends [infer Rw extends ParserMonad, infer Ast, infer _UpdatedEnv]
		? Ast extends DbtyperErrorShape
			? SkipFailedExpression<Rw, Ast>
			: (
						Grp extends GroupingContext ? GroupingPlacementError<Db, Ast, Scope, Grp> : null
				  ) extends infer Ge extends DbtyperErrorShape
				? SkipFailedExpression<Rw, Ge> // PGT-52
				: AggregateInClause<Db, Ast, C> extends infer Agg extends DbtyperErrorShape
					? SkipFailedExpression<Rw, Agg>
					: ConditionError<Ast, Db, Scope, Params, C> extends infer E
						? E extends DbtyperErrorShape
							? ConditionProbes<E, Ast, Db, Scope, Params, C, E> extends infer Found
								? Found extends readonly unknown[]
									? ValidCondition<SkipToken<Rw, Found>, Ast, Db, Scope, C>
									: Found extends DbtyperErrorShape
										? SkipFailedExpression<Rw, Found>
										: never
								: never
							: ValidCondition<Rw, Ast, Db, Scope, C>
						: never
		: never

type ValidCondition<
	Rw extends ParserMonad,
	Ast,
	Db extends JsqlDatabaseShape,
	Scope extends ScopeMap,
	C extends ConditionClause,
> = C extends Narrowing
	? [Rw, { reads: ViewReads<Db, Ast, Scope>; targets: [NarrowTargets<Ast>] }]
	: [Rw, ViewReads<Db, Ast, Scope>] // null, but a CREATE VIEW's types read (#210)

/** #310: an aggregate call in a condition with no `aggregates` (WHERE, JOIN ON) is an error in both engines. */
type AggregateInClause<Db, Ast, C extends ConditionClause> = C extends Aggregating
	? null
	: Ast extends ScalarExprAst
		? AstContainsAggregateCall<Db, Ast> extends true
			? AggregateErrorAt<
					FormatError<Errors["AGGREGATE_NOT_ALLOWED_IN_CLAUSE"], [C["name"]]>,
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
	C extends ConditionClause,
> =
	ResolveExpressionAST<Ast, Db, Scope, Params> extends infer R
		? R extends DbtyperErrorShape
			? WithErrorClause<R, C["name"]>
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
	C extends ConditionClause,
	First,
	Acc extends readonly unknown[] = [],
> =
	BindOnceProbes<Params, E> extends infer Bound extends ExpressionParamsShape
		? ConditionError<Ast, Db, Scope, Bound, C> extends infer E2
			? E2 extends null
				? [...Acc, ...ProbeBindingsOf<E>]
				: IsParamProbeFound<E2> extends true
					? ConditionProbes<E2, Ast, Db, Scope, Bound, C, First, [...Acc, ...ProbeBindingsOf<E>]>
					: E2
			: never
		: First
