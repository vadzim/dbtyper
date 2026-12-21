import type { OtherDialectTitle } from "../core/dialect.ts"
import type { FunctionCatalogFacts } from "../core/dialect-statement-facts.ts"
import type { JsqlDatabaseShape } from "../core/jsql-shapes.ts"
import type { SqlTypeShape, SqlUnknown } from "../core/sql-type-shape.ts"
import type { DbtyperErrorShape, Errors, FormatError } from "../dbtyper-error.ts"
import type {
	CatalogRow,
	IsBuiltinFunction,
	IsCatalogFunction,
	IsTableRow,
	IsWindowCapableRow,
	IsWindowOnlyRow,
} from "./function-catalog.ts"
import type {
	FunctionCatalogOf,
	IsDeclaredFunction,
	PickDeclaredRow,
	TableFunctionOutsideFrom,
} from "./declared-functions.ts"
import type { CatalogArityError } from "./function-catalog-arity.ts"
import type { CatalogArgTypeError } from "./function-catalog-arg-types.ts"
import type { JsonLiteralArgs } from "../core/json-shape-union.ts"
import type { ArgTypeCheck } from "./function-catalog-argtypes.ts"
import type { CatalogRowResult } from "./function-catalog-result.ts"
import type { EnumPeerCheck } from "./parse-enum-checks.ts"
import type { EmptyExpressionParams, ExpressionParamsShape, ScalarExprAst } from "./parse-expression.ts"
import type { ScopeMap } from "./parser-scope.ts"
import type { ResolveExpressionAST } from "./resolve-expression.ts"
import type { JsonBuildResult } from "./resolve-json.ts"
import type { JsonRowArg } from "./resolve-json-rows.ts"

/** A catalog row of a JSON-building call or JSON aggregate, whose arguments may be whole rows (JSON-6, JSON-7). */
/** A PostgreSQL JSON call (base `json` / `jsonb`): it may take whole rows (JSON-6); SQLite's (base `text`) may not. */
type JsonCallRow = readonly [`json${string}/${string}`, string, "json" | "json-aggregate", ...unknown[]]

/**
 * {@link ResolveFunctionArgsList} for the arguments of a JSON call, tried when the plain list gave an error: an
 * argument that does not resolve as an expression may be a whole row (`u`, `u.*`, JSON-6) or `ROW(…)` (JSON-7). A
 * separate copy, entered after an error only: a parameter on the shared one would split its cache by function
 * name, and no other call may pay for JSON (JSON-16).
 */
type ResolveJsonArgsList<
	Args extends readonly (ScalarExprAst | { kind: "star" })[],
	Db extends JsqlDatabaseShape,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape = EmptyExpressionParams,
	Acc extends readonly SqlTypeShape[] = [],
> = Args extends readonly [infer First, ...infer Rest extends readonly (ScalarExprAst | { kind: "star" })[]]
	? First extends { kind: "star" }
		? ResolveJsonArgsList<Rest, Db, Scope, Params, readonly [...Acc, SqlUnknown]>
		: First extends ScalarExprAst
			? ResolveExpressionAST<First, Db, Scope, Params> extends infer Res
				? Res extends DbtyperErrorShape
					? JsonRowArg<First, Res, Db, Scope, Params> extends infer Arg
						? Arg extends DbtyperErrorShape
							? Arg
							: Arg extends SqlTypeShape
								? ResolveJsonArgsList<Rest, Db, Scope, Params, readonly [...Acc, Arg]>
								: never
						: never
					: Res extends SqlTypeShape
						? ResolveJsonArgsList<Rest, Db, Scope, Params, readonly [...Acc, Res]>
						: never
				: never
			: never
	: Acc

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
	Grouped extends boolean = false,
	L extends string = Lowercase<Name>,
	C extends FunctionCatalogFacts = FunctionCatalogOf<Db>,
> =
	IsCatalogFunction<C, L> extends true
		? IsTableRow<CatalogRow<C, L, Args["length"]>> extends InFrom
			? ResolveCatalogRowCall<Name, Args, Db, Scope, Params, Windowed, Grouped, L, C>
			: IsDeclaredFunction<C, L> extends true
				? TableFunctionOutsideFrom<Name> // FN-42
				: BuiltinOutsideItsPlace<Name, Args, Db, Scope, Params, L, C>
		: UnknownFunction<Db, C, Name, L>

/**
 * A built-in called where its kind is not allowed (a table-valued function outside FROM, PGT-54, SQLT-72): unknown,
 * but an argument of the wrong type is reported first (PGT-45: `select jsonb_each(s)` names the jsonb it needs).
 */
type BuiltinOutsideItsPlace<
	Name extends string,
	Args extends readonly (ScalarExprAst | { kind: "star" })[],
	Db extends JsqlDatabaseShape,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape,
	L extends string,
	C extends FunctionCatalogFacts,
> =
	ResolveFunctionArgsList<Args, Db, Scope, Params> extends infer ArgsRes extends readonly SqlTypeShape[]
		? ArgTypeCheck<C, L, ArgsRes, Args> extends infer Typed extends DbtyperErrorShape
			? Typed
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
	Grouped extends boolean,
	L extends string,
	C extends FunctionCatalogFacts,
> =
	ArgsTupleContainsStar<Args> extends true
		? L extends "count"
			? CatalogRowResult<C, CatalogRow<C, "count", 0>, [], Grouped>
			: FormatError<Errors["STAR_IS_ONLY_ALLOWED_AS_COUNT_STAR_ARGUMENT"], []>
		: ResolveFunctionArgsList<Args, Db, Scope, Params> extends infer ArgsRes
			? ArgsRes extends DbtyperErrorShape
				? CatalogRow<C, L, Args["length"]> extends JsonCallRow
					? JsonCallWithRows<Name, Args, Db, Scope, Params, Windowed, Grouped, L, C, ArgsRes>
					: ArgsRes
				: ArgsRes extends readonly SqlTypeShape[]
					? CallRow<C, L, ArgsRes, Args, Db> extends infer Row
						? Row extends DbtyperErrorShape
							? Row
							: CatalogArityError<Row, ArgsRes, L> extends infer Arity
								? Arity extends DbtyperErrorShape
									? Arity
									: CatalogArgTypeError<Row, ArgsRes, Args, Name> extends infer Ae extends
												DbtyperErrorShape
										? Ae // PGT-30, PGT-52 (#302)
										: IsTableRow<Row> extends true
											? ArgTypeCheck<C, L, ArgsRes, Args> extends infer Typed extends
													DbtyperErrorShape
												? Typed // PGT-45: json_each & co. check their argument in FROM too (3651)
												: SqlUnknown
											: EnumPeerCheck<Db, L, ArgsRes, Args> extends infer Peer extends
														DbtyperErrorShape
												? Peer
												: ArgTypeCheck<C, L, ArgsRes, Args> extends infer Typed extends
															DbtyperErrorShape
													? Typed
													: Windowed extends false
														? Row extends WindowOrJsonRow // one test for both (JSON-16: no cost for other rows)
															? IsWindowOnlyRow<Row> extends true
																? FormatError<
																		Errors["WINDOW_FUNCTION_REQUIRES_OVER_CLAUSE"],
																		[Name]
																	>
																: CallResult<C, Row, ArgsRes, Grouped, Db, Name, Args>
															: CatalogRowResult<C, Row, ArgsRes, Grouped>
														: IsWindowCapableRow<Row> extends true
															? Row extends readonly [
																	unknown,
																	string,
																	"json-aggregate",
																	...unknown[],
																]
																? CallResult<C, Row, ArgsRes, false, Db, Name, Args> // JSON-5 with OVER
																: CatalogRowResult<C, Row, ArgsRes>
															: UnknownFunction<Db, C, Name, L>
								: never
						: never
					: never
			: never

/**
 * A JSON call whose plain argument list gave the error `Err` (JSON-6, JSON-7): the arguments read again with whole
 * rows and `ROW(…)` allowed, then the result as {@link CallResult} gives it (a JSON row has no arity rule and no peer
 * parameters; with OVER only a JSON aggregate is a call).
 */
type JsonCallWithRows<
	Name extends string,
	Args extends readonly (ScalarExprAst | { kind: "star" })[],
	Db extends JsqlDatabaseShape,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape,
	Windowed extends boolean,
	Grouped extends boolean,
	L extends string,
	C extends FunctionCatalogFacts,
	Err,
> =
	ResolveJsonArgsList<Args, Db, Scope, Params> extends infer Rows
		? Rows extends DbtyperErrorShape
			? Err
			: Rows extends readonly SqlTypeShape[]
				? CatalogRow<C, L, Args["length"]> extends infer Row
					? Windowed extends false
						? CallResult<C, Row, Rows, Grouped, Db, Name, Args>
						: IsWindowCapableRow<Row> extends true
							? CallResult<C, Row, Rows, false, Db, Name, Args>
							: UnknownFunction<Db, C, Name, L>
					: never
				: never
		: never

/**
 * A row that needs OVER, a JSON-building scalar (kind `json`, result code `"<base>/<build>"`), a JSON aggregate
 * (`json-aggregate`) or COALESCE (`first-value`: its string literals are JSON values when it gives json, JSON-8).
 */
type WindowOrJsonRow =
	| readonly [unknown, string, "window" | "json" | "json-aggregate", ...unknown[]]
	| readonly ["first-value", ...unknown[]]

/**
 * The result of a catalog row for resolved arguments; a JSON-building row (result code `"<base>/<build>"`, e.g.
 * `"json/object"`) gives a structural JSON type (resolve-json.ts, JSON-3, JSON-4) with the row's nullability.
 */
type CallResult<
	C extends FunctionCatalogFacts,
	Row,
	ArgsRes extends readonly SqlTypeShape[],
	Grouped extends boolean,
	Db,
	Name extends string,
	Args extends readonly unknown[],
> = Row extends readonly [`${infer Base}/${infer Build}`, ...unknown[]]
	? CatalogRowResult<C, Row, ArgsRes, Grouped> extends infer R extends SqlTypeShape
		? JsonBuildResult<Db, Base, Build, Name, Args, ArgsRes, R["nullable"]>
		: CatalogRowResult<C, Row, ArgsRes, Grouped>
	: CatalogRowResult<C, Row, ArgsRes, Grouped> extends infer R
		? Row extends readonly ["first-value", ...unknown[]]
			? R extends { type: "json" | "jsonb" }
				? CatalogRowResult<C, Row, JsonLiteralArgs<ArgsRes, Args>, Grouped> // JSON-5, JSON-8
				: R
			: R
		: never

/** The row a call uses: a built-in's row by its argument count; a declared function's overload by its arguments (FN-40). */
type CallRow<
	C extends FunctionCatalogFacts,
	L extends string,
	ArgsRes extends readonly SqlTypeShape[],
	Args extends readonly unknown[],
	Db,
> =
	IsBuiltinFunction<C, L> extends true
		? CatalogRow<C, L, ArgsRes["length"]>
		: C extends { declared: infer D }
			? L extends keyof D
				? PickDeclaredRow<D[L], ArgsRes, Args, Db>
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

/**
 * CORE-2, CORE-30: nullability of a function call on top of its base result type. An aggregate is resolved as grouped
 * (each group holds a row) in the select list of a SELECT with a qualifying GROUP BY (`groupedRows` on `Db`, set by
 * parse-select-finish.ts), unless the call has FILTER (`Filtered`); a windowed call never is.
 */
export type ResolveFunctionCall<
	Name extends string,
	Args extends readonly (ScalarExprAst | { kind: "star" })[],
	Db extends JsqlDatabaseShape,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape = EmptyExpressionParams,
	InFrom extends boolean = false,
	Filtered extends boolean = false,
> = ResolveCatalogFunctionCall<
	Name,
	Args,
	Db,
	Scope,
	Params,
	false,
	InFrom,
	Db extends { groupedRows: true } ? (Filtered extends true ? false : true) : false
>

export type ResolveWindowFunction<
	Name extends string,
	Args extends readonly (ScalarExprAst | { kind: "star" })[],
	Db extends JsqlDatabaseShape,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape = EmptyExpressionParams,
> = ResolveCatalogFunctionCall<Name, Args, Db, Scope, Params, true, false>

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

export type FirstExprError<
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
