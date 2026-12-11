import type { DialectFact, FunctionCatalogFacts, OtherDialectTitle } from "../core/dialect.ts"
import type { JsqlDatabaseShape } from "../core/jsql-shapes.ts"
import type { NonNull, Nullable, SqlArray, SqlType, SqlTypeShape, SqlUnknown } from "../core/sql-type-shape.ts"
import type { DbtyperErrorShape, Errors, FormatError } from "../dbtyper-error.ts"
import type {
	CatalogRow,
	IsAggregateCall,
	IsCatalogFunction,
	IsTableRow,
	IsWindowCapableRow,
	IsWindowOnlyRow,
} from "./function-catalog.ts"
import type { CatalogArityError } from "./function-catalog-arity.ts"
import type { CatalogArgTypeError } from "./function-catalog-arg-types.ts"
import type { ArgTypeCheck } from "./function-catalog-argtypes.ts"
import type { CatalogRowResult } from "./function-catalog-result.ts"
import type { EnumPeerCheck } from "./parse-enum-checks.ts"
import type { EmptyExpressionParams, ExpressionParamsShape, ScalarExprAst } from "./parse-expression.ts"
import type { ScopeMap } from "./parser-scope.ts"
import type { ResolveExpressionAST } from "./resolve-expression.ts"
import type { ConditionProbeOr, IsConditionType } from "./resolve-operators.ts"
import type { WithErrorClause } from "./resolve-column-ref.ts"

type ResolveFunctionArgsList<
	Args extends readonly (ScalarExprAst | { kind: "star" })[],
	Db extends JsqlDatabaseShape,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape = EmptyExpressionParams,
	Acc extends readonly SqlTypeShape[] = [],
> = Args extends readonly [infer First, ...infer Rest extends readonly (ScalarExprAst | { kind: "star" })[]]
	? First extends { kind: "star" }
		? ResolveFunctionArgsList<Rest, Db, Scope, Params, readonly [...Acc, SqlUnknown]>
		: First extends ScalarExprAst
			? ResolveExpressionAST<First, Db, Scope, Params> extends infer Res
				? Res extends DbtyperErrorShape
					? Res
					: Res extends SqlTypeShape
						? ResolveFunctionArgsList<Rest, Db, Scope, Params, readonly [...Acc, Res]>
						: never
				: never
			: never
	: Acc

type ArgsTupleContainsStar<Args extends readonly (ScalarExprAst | { kind: "star" })[]> = Args extends readonly [
	infer Head,
	...infer Tail extends readonly (ScalarExprAst | { kind: "star" })[],
]
	? Head extends { kind: "star" }
		? true
		: ArgsTupleContainsStar<Tail>
	: false

/**
 * SQLT-44…SQLT-52, PGT-27…PGT-33, FN-19…FN-21: a call in a chain, typed from its row in the function catalog of the
 * dialect (`functionCatalog`, src/parser/function-catalog.ts): argument count, window rules, result type and
 * nullability are columns of the row. A name that is not in the catalog is FN-1 (with the other dialect's hint,
 * SQLT-52, PGT-34). `Windowed`: the call has an OVER clause. `InFrom`: the call is a FROM item; a table-valued
 * function (kind "table") is one only there, elsewhere it is unknown (SQLT-72); in FROM its result is no value
 * (`SqlUnknown`): the FROM parser takes its columns from the catalog's `tables`.
 */
type ResolveCatalogFunctionCall<
	Name extends string,
	Args extends readonly (ScalarExprAst | { kind: "star" })[],
	Db extends JsqlDatabaseShape,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape,
	Windowed extends boolean,
	InFrom extends boolean,
	L extends string = Lowercase<Name>,
	C extends FunctionCatalogFacts = DialectFact<Db, "functionCatalog">,
> =
	IsCatalogFunction<C, L> extends true
		? IsTableRow<CatalogRow<C, L, Args["length"]>> extends InFrom
			? ResolveCatalogRowCall<Name, Args, Db, Scope, Params, Windowed, L, C>
			: UnknownFunction<Db, C, Name, L>
		: UnknownFunction<Db, C, Name, L>

/** {@link ResolveCatalogFunctionCall} of a name that is in the catalog, in a position its kind allows. */
type ResolveCatalogRowCall<
	Name extends string,
	Args extends readonly (ScalarExprAst | { kind: "star" })[],
	Db extends JsqlDatabaseShape,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape,
	Windowed extends boolean,
	L extends string,
	C extends FunctionCatalogFacts,
> =
	ArgsTupleContainsStar<Args> extends true
		? L extends "count"
			? CatalogRowResult<C, CatalogRow<C, "count", 0>, []>
			: FormatError<Errors["STAR_IS_ONLY_ALLOWED_AS_COUNT_STAR_ARGUMENT"], []>
		: ResolveFunctionArgsList<Args, Db, Scope, Params> extends infer ArgsRes
			? ArgsRes extends DbtyperErrorShape
				? ArgsRes
				: ArgsRes extends readonly SqlTypeShape[]
					? CatalogRow<C, L, ArgsRes["length"]> extends infer Row
						? CatalogArityError<Row, ArgsRes, L> extends infer Arity
							? Arity extends DbtyperErrorShape
								? Arity
								: CatalogArgTypeError<Row, ArgsRes, Args, Name> extends infer Ae extends
											DbtyperErrorShape
									? Ae // PGT-30, PGT-52 (#302)
									: IsTableRow<Row> extends true
										? SqlUnknown
										: EnumPeerCheck<Db, L, ArgsRes, Args> extends infer Peer extends
													DbtyperErrorShape
											? Peer
											: ArgTypeCheck<C, L, ArgsRes, Args> extends infer Typed extends
														DbtyperErrorShape
												? Typed
												: Windowed extends false
													? IsWindowOnlyRow<Row> extends true
														? FormatError<
																Errors["WINDOW_FUNCTION_REQUIRES_OVER_CLAUSE"],
																[Name]
															>
														: CatalogRowResult<C, Row, ArgsRes>
													: IsWindowCapableRow<Row> extends true
														? CatalogRowResult<C, Row, ArgsRes>
														: UnknownFunction<Db, C, Name, L>
							: never
						: never
					: never
			: never

type PgHint<Hint extends string> = Hint extends "" ? "" : `; ${Hint}`

/** FN-1; SQLT-52, PGT-34: a name of the other dialect's catalog names its replacement. */
type UnknownFunction<
	Db,
	C extends FunctionCatalogFacts,
	Name extends string,
	L extends string,
> = L extends keyof C["hints"]
	? C["hints"][L] extends infer Hint extends string
		? FormatError<
				Errors["UNKNOWN_FUNCTION"],
				[Hint extends "" ? Name : `${Name}. ${Name}() is ${OtherDialectTitle<Db>}-only${PgHint<Hint>}`]
			>
		: never
	: FormatError<Errors["UNKNOWN_FUNCTION"], [Name]>

/** CORE-2, CORE-3: nullability of a function call on top of its base result type. */
export type ResolveFunctionCall<
	Name extends string,
	Args extends readonly (ScalarExprAst | { kind: "star" })[],
	Db extends JsqlDatabaseShape,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape = EmptyExpressionParams,
	InFrom extends boolean = false,
	L extends string = Lowercase<Name>,
> = ResolveCatalogFunctionCall<Name, Args, Db, Scope, Params, false, InFrom, L>

export type ResolveWindowFunction<
	Name extends string,
	Args extends readonly (ScalarExprAst | { kind: "star" })[],
	Db extends JsqlDatabaseShape,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape = EmptyExpressionParams,
	L extends string = Lowercase<Name>,
> = ResolveCatalogFunctionCall<Name, Args, Db, Scope, Params, true, false, L>

/**
 * FN-30 (#216): the columns of an inline `OVER (PARTITION BY … ORDER BY … frame)` resolve against the FROM scope, as
 * the columns of a WINDOW definition do (the spec comes from the one window-spec parser). `null` when all resolve
 * (and for `OVER w`, which has none); else the first error.
 */
export type WindowSpecResolveError<
	Over,
	Db extends JsqlDatabaseShape,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape,
> = Over extends {
	partition_by: infer P extends readonly ScalarExprAst[]
	order_by: infer O extends readonly { expr: ScalarExprAst }[]
	frame: infer F
}
	? FirstExprError<
			readonly [
				...P,
				...{ [I in keyof O]: O[I]["expr"] },
				...(F extends readonly ScalarExprAst[] ? F : readonly []),
			],
			Db,
			Scope,
			Params
		>
	: null

type FirstExprError<
	Exprs extends readonly ScalarExprAst[],
	Db extends JsqlDatabaseShape,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape,
> = Exprs extends readonly [infer H extends ScalarExprAst, ...infer T extends readonly ScalarExprAst[]]
	? ResolveExpressionAST<H, Db, Scope, Params> extends infer R
		? R extends DbtyperErrorShape
			? R
			: FirstExprError<T, Db, Scope, Params>
		: never
	: null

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
 * always nullable (CORE-3). One term and the argument count (`mode` none, the others one) are 3642, a non-numeric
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
					: ConditionProbeOr<Db, C, FormatError<Errors["EXPRESSION_MUST_BE_BOOLEAN"], [C["type"]]>>
				: FormatError<Errors["EXPRESSION_MUST_BE_BOOLEAN"], ["unknown"]>
		: never
	: R
