import type { JsqlDatabaseShape, JsqlSelectStatementResult } from "../core/jsql-shapes.ts"
import type { ParamProbeFound, ParamUnresolved } from "../core/param-probe.ts"
import type { ComparisonClassesOf, DialectFact } from "../core/dialect.ts"
import type { NonNull, Nullable, SqlArray, SqlBoolean, SqlTypeShape, SqlUnknown } from "../core/sql-type-shape.ts"
import type { DbtyperErrorShape, Errors, FormatError } from "../dbtyper-error.ts"
import type { WiderNumeric } from "./common-numeric-type.ts"
import type { EnumComparisonCheck, WithEnumCheck } from "./parse-enum-checks.ts"
import type { EmptyExpressionParams, ExpressionParamsShape, ScalarExprAst } from "./parse-expression-ast.ts"
import type { SingleProjectionColumn } from "./parse-expression-cast.ts"
import type { ReturnsExactlyOneRow } from "./scalar-subquery-one-row.ts"
import type { ScopeMap } from "./parser-scope.ts"
import type { MergeComparison, SameComparisonClass } from "./resolve-expression-compare.ts"
import type { ResolveExpressionAST } from "./resolve-expression.ts"

export type ResolveArrayCtorElements<
	Els extends readonly ScalarExprAst[],
	Db extends JsqlDatabaseShape,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape,
	AccTypes extends readonly SqlTypeShape[] = readonly [],
> = Els extends readonly [infer H extends ScalarExprAst, ...infer R extends readonly ScalarExprAst[]]
	? ResolveExpressionAST<H, Db, Scope, Params> extends infer V
		? V extends DbtyperErrorShape
			? V
			: V extends SqlTypeShape
				? ResolveArrayCtorElements<R, Db, Scope, Params, readonly [...AccTypes, V]>
				: never
		: never
	: InferArrayType<AccTypes, DialectFact<Db, "numericOrder">>

type InferArrayType<Types extends readonly SqlTypeShape[], Order extends readonly string[]> = Types extends readonly []
	? FormatError<Errors["CANNOT_DETERMINE_TYPE_OF_EMPTY_ARRAY"], []>
	: Types extends readonly [infer First extends SqlTypeShape, ...infer Rest extends readonly SqlTypeShape[]]
		? UnifyArrayElementTypes<First, Rest, Order> extends infer Unified extends SqlTypeShape
			? { type: "array"; arg: Unified; nullable: false }
			: never
		: never

/**
 * The element type of `ARRAY[…]`: numeric elements widen to the widest (#316, PostgreSQL docs 10.5: `array[qty, big]`
 * is `bigint[]`); nullable when any element is; elements of different classes give `unknown`.
 */
type UnifyArrayElementTypes<
	First extends SqlTypeShape,
	Rest extends readonly SqlTypeShape[],
	Order extends readonly string[],
> = Rest extends readonly []
	? First
	: Rest extends readonly [infer Next extends SqlTypeShape, ...infer Tail extends readonly SqlTypeShape[]]
		? First["type"] extends "null"
			? UnifyArrayElementTypes<Nullable<Next>, Tail, Order> // `array[null, big]` is bigint[]
			: SameComparisonClass<First, Next> extends true
				? WiderNumeric<Order, First, Next> extends infer W extends SqlTypeShape
					? UnifyArrayElementTypes<
							[First["nullable"] | Next["nullable"]] extends [false] ? W : Nullable<W>,
							Tail,
							Order
						>
					: never
				: SqlUnknown
		: never

// Parse expression to AST to be resolved later when `FROM` scope is known (`OR` … `AND` … `NOT` … comparisons … arithmetic).

type ValidateInListElement<
	L extends SqlTypeShape,
	R extends SqlTypeShape,
	LAst = never,
	RAst = never,
	Classes = {},
> = L["type"] extends "null"
	? never
	: R["type"] extends "null"
		? FormatError<Errors["INCOMPATIBLE_TYPES_IN_IN_LIST"], []>
		: SameComparisonClass<L, R, LAst, RAst, Classes> extends true
			? true
			: FormatError<Errors["INCOMPATIBLE_TYPES_IN_IN_LIST"], []>

export type ResolveInListItemsAgainstLeft<
	Left extends SqlTypeShape,
	LeftAst,
	Items extends readonly ScalarExprAst[],
	Db extends JsqlDatabaseShape,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape = EmptyExpressionParams,
> = Items extends readonly [infer H extends ScalarExprAst, ...infer Tail extends readonly ScalarExprAst[]]
	? ResolveExpressionAST<H, Db, Scope, Params> extends infer Hv
		? Hv extends DbtyperErrorShape
			? Hv
			: Hv extends SqlTypeShape
				? WithEnumCheck<
						EnumComparisonCheck<Db, Left, LeftAst, Hv, H>,
						ValidateInListElement<Left, Hv, LeftAst, H, ComparisonClassesOf<Db>>
					> extends infer V
					? V extends DbtyperErrorShape
						? V
						: V extends true
							? Tail extends readonly []
								? SqlBoolean
								: ResolveInListItemsAgainstLeft<Left, LeftAst, Tail, Db, Scope, Params>
							: never
					: never
				: never
		: never
	: FormatError<Errors["IN_LIST_MUST_NOT_BE_EMPTY"], []>

export type ResolveScalarSubquerySel<S extends JsqlSelectStatementResult, Db = null> =
	SingleProjectionColumn<S["returning"]> extends true
		? keyof S["returning"] extends infer K extends keyof S["returning"]
			? S["returning"][K] extends infer ColType extends SqlTypeShape
				? // CORE-4: a scalar subquery may return no row, unless it is an aggregate query (CORE-31): then it is nullable only through its item
					ReturnsExactlyOneRow<S, Db> extends true
					? ColType
					: Nullable<ColType>
				: FormatError<Errors["SCALAR_SUBQUERY_COLUMN_INFERENCE_FAILED"], []>
			: FormatError<Errors["SCALAR_SUBQUERY_COLUMN_INFERENCE_FAILED"], []>
		: FormatError<Errors["SCALAR_SUBQUERY_MUST_PROJECT_EXACTLY_ONE_COLUMN"], []>

/** #284: `ARRAY(subquery)` is a non-null array of the column's type (an empty result is an empty array). */
export type ResolveArraySubquerySel<S extends JsqlSelectStatementResult> =
	SingleProjectionColumn<S["returning"]> extends true
		? ResolveScalarSubquerySel<S> extends infer Col
			? Col extends DbtyperErrorShape
				? Col
				: keyof S["returning"] extends infer K extends keyof S["returning"]
					? S["returning"][K] extends infer ColType extends SqlTypeShape
						? SqlArray<ColType>
						: never
					: never
			: never
		: FormatError<Errors["ARRAY_SUBQUERY_ONE_COLUMN"], []> // FN-56

type SubSelectColumnAtom<S extends JsqlSelectStatementResult> =
	SingleProjectionColumn<S["returning"]> extends true
		? keyof S["returning"] extends infer K extends keyof S["returning"]
			? S["returning"][K] extends infer ColType extends SqlTypeShape
				? ColType
				: FormatError<Errors["IN_SUBQUERY_COLUMN_INFERENCE_FAILED"], []>
			: FormatError<Errors["IN_SUBQUERY_COLUMN_INFERENCE_FAILED"], []>
		: FormatError<Errors["IN_SUBQUERY_MUST_PROJECT_EXACTLY_ONE_COLUMN"], []>

export type ResolveInSubqueryAst<
	Lexpr extends ScalarExprAst,
	Sub extends JsqlSelectStatementResult,
	Db extends JsqlDatabaseShape,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape = EmptyExpressionParams,
> =
	ResolveExpressionAST<Lexpr, Db, Scope, Params> extends infer Lv
		? Lv extends DbtyperErrorShape
			? Lv
			: Lv extends SqlTypeShape
				? SubSelectColumnAtom<Sub> extends infer Rv
					? Rv extends DbtyperErrorShape
						? Rv
						: Rv extends SqlTypeShape
							? ValidateInListElement<Lv, Rv, never, never, ComparisonClassesOf<Db>> extends true
								? NullableWhen<Rv["nullable"]> // CORE-2 (#155): NULL when nothing matches and a row is NULL
								: FormatError<Errors["INCOMPATIBLE_TYPES_IN_IN_SUBQUERY"], []> // 2505, not the IN-list code
							: never
					: never
				: never
		: never

export type ResolveAnyAllSomeOp<
	_Op extends string,
	L extends ScalarExprAst,
	R extends ScalarExprAst | JsqlSelectStatementResult,
	Db extends JsqlDatabaseShape,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape = EmptyExpressionParams,
> =
	ResolveExpressionAST<L, Db, Scope, Params> extends infer Lv
		? Lv extends DbtyperErrorShape
			? Lv
			: Lv extends SqlTypeShape
				? R extends JsqlSelectStatementResult
					? SubSelectColumnAtom<R> extends infer Rv
						? Rv extends DbtyperErrorShape
							? Rv
							: Rv extends SqlTypeShape
								? MergeComparison<Lv, Rv, never, never, ComparisonClassesOf<Db>> extends infer V
									? V extends DbtyperErrorShape
										? V
										: NullableWhen<Rv["nullable"]> // CORE-2 (#155)
									: never
								: never
						: never
					: R extends ScalarExprAst
						? ResolveExpressionAST<R, Db, Scope, Params> extends infer Rv
							? Rv extends DbtyperErrorShape
								? Rv
								: Rv extends SqlTypeShape
									? Rv["type"] extends "array" | "unknown"
										? [Lv, Rv] extends [
												{ type: "param-probe"; arg: infer LK extends string | number },
												{ type: "array"; arg: infer El extends SqlTypeShape },
											]
											? ParamProbeFound<LK, NonNull<El>> // #292: `:p = ANY(array_col)`: the element type
											: Rv["arg"] extends { nullable: true }
												? Nullable<SqlBoolean> // CORE-2 (#155): NULL when nothing matches and an element is NULL
												: SqlBoolean
										: Rv extends { type: "param-probe"; arg: infer K extends string | number }
											? ArrayParamProbe<K, Lv> // FN-22, CORE-6 (#163): a parameter is an array of the left type
											: FormatError<Errors["ANY_ALL_SOME_REQUIRES_ARRAY_OR_SUBQUERY"], []>
									: never
							: never
						: never
				: never
		: never

type NullableWhen<N> = N extends true ? Nullable<SqlBoolean> : SqlBoolean

/** `x = ANY($1)`: the parameter is an array of the type of `x`; nothing when `x` has no type itself. */
type ArrayParamProbe<K extends string | number, Lv extends SqlTypeShape> = Lv extends {
	type: "param-probe"
	arg: infer LK extends string | number
}
	? ParamUnresolved<LK> // CORE-7 (PARAM-21 Check): `:a = ANY(:ids)`, unless another position types `:a`
	: Lv["type"] extends "null" | "param-unused" | "unknown"
		? FormatError<Errors["ANY_ALL_SOME_REQUIRES_ARRAY_OR_SUBQUERY"], []>
		: ParamProbeFound<K, SqlArray<NonNull<Lv>>>
