import type { DialectFact } from "../core/dialect.ts"
import type { JsqlDatabaseShape } from "../core/jsql-shapes.ts"
import type { NonNull, Nullable, SqlArray, SqlType, SqlTypeShape } from "../core/sql-type-shape.ts"
import type { DbtyperErrorShape, Errors, FormatError } from "../dbtyper-error.ts"
import type { IsAggregateCall } from "./function-catalog.ts"
import type { ExpressionParamsShape, ScalarExprAst } from "./parse-expression-ast.ts"
import type { ScopeMap } from "./parser-scope.ts"
import type { ResolveExpressionAST } from "./resolve-expression.ts"
import type { FirstExprError, ResolveFunctionCall } from "./resolve-function.ts"
import type { ConditionProbeOr, IsConditionType } from "./resolve-operators.ts"
import type { WithErrorClause } from "./resolve-column-ref.ts"
import type { ExpressionErrorAt } from "./expression-place.ts"
import type { GroupedCallMark } from "./parse-select-grouped-rows.ts"

/** A plain call (`function_call`) and its tail; an aggregate the grouped pass marked resolves as grouped (CORE-30). */
export type ResolveCallWithTail<
	Ast,
	FnName extends string,
	FArgs extends readonly (ScalarExprAst | { kind: "star" })[],
	Db extends JsqlDatabaseShape,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape,
> = ResolveCallTail<
	Ast,
	ResolveFunctionCall<
		FnName,
		FArgs,
		Db,
		Scope,
		Params,
		Ast extends { from: true } ? true : false,
		Ast extends GroupedCallMark ? true : false
	>,
	FnName,
	FArgs,
	Db,
	Scope,
	Params
>

/** PGT-51 (FN-Q13 A): the functions that take WITHIN GROUP; hypothetical-set aggregates are 3641. */
type OrderedSetName = "percentile_cont" | "percentile_disc" | "mode"

/**
 * FN-54, FN-55, PGT-51: the tail of a call, an aggregate ORDER BY, WITHIN GROUP terms and a FILTER condition, checked
 * once the call itself resolved to `R` (`R` is an error: it stays). On a call that is no aggregate they are 3643
 * (WITHIN GROUP after a function that is not an ordered-set aggregate: 3641; an ordered-set aggregate without it:
 * 3642); the ORDER BY terms resolve like the select list (2300, 2307), the FILTER condition like WHERE (2600); only
 * WITHIN GROUP sets the type. A call without a tail (the common case) costs two tests.
 */
export type ResolveCallTail<
	Ast,
	R,
	Name extends string,
	Args extends readonly unknown[],
	Db extends JsqlDatabaseShape,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape,
> = "within" extends keyof Ast
	? Lowercase<Name> extends OrderedSetName
		? R extends DbtyperErrorShape
			? R
			: WithinGroupResult<Ast, Name, Args, Db, Scope, Params> extends infer W
				? W extends DbtyperErrorShape
					? W
					: FilterError<Ast, W, Db, Scope, Params>
				: never
		: FormatError<Errors["WITHIN_GROUP_NOT_ORDERED_SET"], []>
	: R extends DbtyperErrorShape
		? R
		: [keyof Ast & ("order" | "filter")] extends [never]
			? Lowercase<Name> extends OrderedSetName
				? FormatError<Errors["ORDERED_SET_AGGREGATE_NEEDS_WITHIN_GROUP"], [Name]>
				: R
			: Lowercase<Name> extends OrderedSetName
				? FormatError<Errors["ORDERED_SET_AGGREGATE_NEEDS_WITHIN_GROUP"], [Name]>
				: IsAggregateCall<DialectFact<Db, "functionCatalog">, Lowercase<Name>, Args["length"]> extends true
					? Ast extends { order: infer O extends readonly { expr: ScalarExprAst }[] }
						? FirstExprError<{ [I in keyof O]: O[I]["expr"] }, Db, Scope, Params> extends infer E extends
								DbtyperErrorShape
							? E
							: FilterError<Ast, R, Db, Scope, Params>
						: FilterError<Ast, R, Db, Scope, Params>
					: FormatError<Errors["NOT_AN_AGGREGATE_FUNCTION"], [Name]>

/**
 * PGT-51: the type of `f(…) WITHIN GROUP (ORDER BY e)`: `percentile_cont` is `double precision` over a numeric `e` and
 * `interval` over an interval, `percentile_disc` and `mode` the type of `e`; a fraction array gives an array of it;
 * always nullable (CORE-30). One term and the argument count (`mode` none, the others one) are 3642, a non-numeric
 * fraction or an `e` that does not fit is 3644.
 */
type WithinGroupResult<
	Ast,
	Name extends string,
	Args extends readonly unknown[],
	Db extends JsqlDatabaseShape,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape,
	L extends string = Lowercase<Name>,
> = L extends OrderedSetName
	? Ast extends { order: unknown }
		? FormatError<Errors["ORDERED_SET_AGGREGATE_NEEDS_WITHIN_GROUP"], [Name]>
		: Ast extends { within: readonly [infer T extends { expr: ScalarExprAst }] }
			? Args["length"] extends (L extends "mode" ? 0 : 1)
				? ResolveExpressionAST<T["expr"], Db, Scope, Params> extends infer E
					? E extends DbtyperErrorShape
						? E
						: E extends SqlTypeShape
							? L extends "mode"
								? Nullable<NonNull<E>>
								: Args extends readonly [infer F extends ScalarExprAst]
									? ResolveExpressionAST<F, Db, Scope, Params> extends infer FV
										? FV extends DbtyperErrorShape
											? FV
											: FV extends SqlTypeShape
												? PercentileResult<
														L,
														E,
														FV,
														DialectFact<Db, "functionCatalog">["numericOrder"][number],
														Name
													>
												: never
										: never
									: never
							: never
					: never
				: FormatError<Errors["ORDERED_SET_AGGREGATE_NEEDS_WITHIN_GROUP"], [Name]>
			: FormatError<Errors["ORDERED_SET_AGGREGATE_NEEDS_WITHIN_GROUP"], [Name]>
	: FormatError<Errors["WITHIN_GROUP_NOT_ORDERED_SET"], []>

type PercentileResult<
	L extends string,
	E extends SqlTypeShape,
	F extends SqlTypeShape,
	Numeric extends string,
	Name extends string,
> = F["type"] extends Numeric | "null" | "param-probe"
	? PercentileOf<L, E, Numeric, Name, false>
	: F extends { type: "array"; arg: infer FE extends SqlTypeShape }
		? FE["type"] extends Numeric | "null"
			? PercentileOf<L, E, Numeric, Name, true>
			: FormatError<
					Errors["ORDERED_SET_AGGREGATE_ARGUMENT_TYPE"],
					[Name, `the fraction must be numeric, got ${F["type"]}`]
				>
		: FormatError<
				Errors["ORDERED_SET_AGGREGATE_ARGUMENT_TYPE"],
				[Name, `the fraction must be numeric, got ${F["type"]}`]
			>

type PercentileOf<
	L extends string,
	E extends SqlTypeShape,
	Numeric extends string,
	Name extends string,
	Array extends boolean,
> = (
	L extends "percentile_disc"
		? NonNull<E>
		: E["type"] extends Numeric
			? SqlType<"double precision">
			: E["type"] extends "interval"
				? SqlType<"interval">
				: FormatError<Errors["ORDERED_SET_AGGREGATE_ARGUMENT_TYPE"], [Name, `cannot order by ${E["type"]}`]>
) extends infer Elem
	? Elem extends DbtyperErrorShape
		? Elem
		: Elem extends SqlTypeShape
			? Nullable<Array extends true ? SqlArray<Elem> : Elem>
			: never
	: never

type FilterError<
	Ast,
	R,
	Db extends JsqlDatabaseShape,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape,
> = Ast extends { filter: infer F extends ScalarExprAst }
	? ResolveExpressionAST<F, Db, Scope, Params> extends infer C
		? C extends DbtyperErrorShape
			? WithErrorClause<C, "FILTER">
			: C extends SqlTypeShape
				? IsConditionType<Db, C> extends true
					? R
					: ExpressionErrorAt<
							ConditionProbeOr<Db, C, FormatError<Errors["EXPRESSION_MUST_BE_BOOLEAN"], [C["type"]]>>,
							F
						> // ERR-14: at the condition
				: FormatError<Errors["EXPRESSION_MUST_BE_BOOLEAN"], ["unknown"]>
		: never
	: R
