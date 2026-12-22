import type { Fts5AuxArgs } from "./resolve-fts5.ts"
import type { OtherDialectTitle } from "../core/dialect.ts"
import type { FunctionCatalogFacts } from "../core/dialect-statement-facts.ts"
import type { JsqlDatabaseShape } from "../core/jsql-shapes.ts"
import type { SqlTypeShape, SqlUnknown } from "../core/sql-type-shape.ts"
import type { DbtyperErrorShape, Errors, FormatError } from "../dbtyper-error.ts"
import type { ExtensionNameError } from "../core/dialect-extensions.ts"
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
import type { CatalogRowResult } from "./function-catalog-result.ts"
import type { EnumPeerCheck } from "./parse-enum-checks.ts"
import type { EmptyExpressionParams, ExpressionParamsShape, ScalarExprAst } from "./parse-expression.ts"
import type { ScopeMap } from "./parser-scope.ts"
import type { ResolveExpressionAST } from "./resolve-expression.ts"
import type { JsonBuildResult } from "./resolve-json.ts"
import type { ArgsTupleContainsStar, ResolveFunctionArgsList, ResolveJsonArgsList } from "./resolve-function-args.ts"

/** A PostgreSQL JSON call (base `json` / `jsonb`): it may take whole rows (JSON-6); SQLite's (base `text`) may not. */
type JsonCallRow = readonly [`json${string}/${string}`, string, "json" | "json-aggregate", ...unknown[]]

/**
 * Where a call stands, the one context the resolver reads: `value` an expression; `grouped` an aggregate in the select
 * list of a SELECT with a qualifying GROUP BY, without FILTER (each group holds a row, CORE-30); `window` a call with
 * an OVER clause; `from` a FROM item (a table-valued function, kind "table", is one only there, SQLT-72, PGT-54).
 */
type CallPlace = "value" | "grouped" | "window" | "from"

/**
 * SQLT-44…SQLT-52, PGT-27…PGT-33, FN-19…FN-21: a call in a chain, typed from its row in the function catalog of the
 * dialect (`functionCatalog`, src/parser/function-catalog.ts): argument count, argument types, window rules, result
 * type and nullability are columns of the row. A name that is not in the catalog is FN-1 (with the other dialect's
 * hint, SQLT-52, PGT-34). A table-valued function outside FROM is unknown (SQLT-72); in FROM its result is no value
 * (`SqlUnknown`): the FROM parser takes its columns from the catalog's `tables`.
 */
type ResolveCatalogFunctionCall<
	Name extends string,
	Args extends readonly (ScalarExprAst | { kind: "star" })[],
	Db extends JsqlDatabaseShape,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape,
	Place extends CallPlace,
	L extends string = Lowercase<Name>,
	C extends FunctionCatalogFacts = FunctionCatalogOf<Db>,
> =
	ExtensionNameError<Db, L, "function"> extends infer ExtErr extends DbtyperErrorShape
		? ExtErr // PGT-55: a pgvector function before CREATE EXTENSION vector
		: IsCatalogFunction<C, L> extends true
			? IsTableRow<CatalogRow<C, L, Args["length"]>> extends (Place extends "from" ? true : false)
				? ResolveCatalogRowCall<Name, Args, Db, Scope, Params, Place, L, C>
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
		? CatalogArgTypeError<CatalogRow<C, L, Args["length"]>, ArgsRes, Args, Name> extends infer Typed extends
				DbtyperErrorShape
			? Typed
			: UnknownFunction<Db, C, Name, L>
		: UnknownFunction<Db, C, Name, L>

/** A row whose arity is `star`: it takes `*` as its argument (`count(*)`, function-catalog.ts). */
type StarRow = readonly [unknown, string, string, "star", ...unknown[]]

/** {@link ResolveCatalogFunctionCall} of a name that is in the catalog, in a position its kind allows. */
type ResolveCatalogRowCall<
	Name extends string,
	Args extends readonly (ScalarExprAst | { kind: "star" })[],
	Db extends JsqlDatabaseShape,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape,
	Place extends CallPlace,
	L extends string,
	C extends FunctionCatalogFacts,
> =
	ArgsTupleContainsStar<Args> extends true
		? CatalogRow<C, L, 0> extends infer Row extends StarRow // FCAT-8: `count(*)`, the `star` arity
			? CatalogRowResult<C, Row, [], Place extends "grouped" ? true : false>
			: FormatError<Errors["STAR_IS_ONLY_ALLOWED_AS_COUNT_STAR_ARGUMENT"], []>
		: // SQLT-61: the FTS5 table argument of an auxiliary function
			Fts5AuxArgs<CatalogRow<C, L, Args["length"]>, Args, Db, Scope, L> extends infer A
			? A extends readonly (ScalarExprAst | { kind: "star" })[]
				? ResolveCatalogRowArgs<Name, A, Db, Scope, Params, Place, L, C>
				: A
			: never

/** {@link ResolveCatalogRowCall} after the star check: the arguments resolved, then the row's checks and result. */
type ResolveCatalogRowArgs<
	Name extends string,
	Args extends readonly (ScalarExprAst | { kind: "star" })[],
	Db extends JsqlDatabaseShape,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape,
	Place extends CallPlace,
	L extends string,
	C extends FunctionCatalogFacts,
> =
	ResolveFunctionArgsList<Args, Db, Scope, Params> extends infer ArgsRes
		? ArgsRes extends DbtyperErrorShape
			? CatalogRow<C, L, Args["length"]> extends JsonCallRow
				? JsonCallWithRows<Name, Args, Db, Scope, Params, Place, L, C, ArgsRes>
				: ArgsRes
			: ArgsRes extends readonly SqlTypeShape[]
				? CallRow<C, L, ArgsRes, Args, Db> extends infer Row
					? Row extends DbtyperErrorShape
						? Row
						: RowCheckError<Name, Row, ArgsRes, Args, Db, L> extends infer E extends DbtyperErrorShape
							? E
							: IsTableRow<Row> extends true
								? SqlUnknown
								: RowCallResult<Name, Row, ArgsRes, Args, Db, Place, L, C>
					: never
				: never
		: never

/**
 * The checks of a row on resolved arguments, in order: the argument count (function-catalog-arity.ts), the argument
 * types (PGT-30, PGT-52, PGT-45: the `args` column, also of a table-valued function in FROM), and for a value the enum
 * peers (parse-enum-checks.ts). The first error, else `null`.
 */
type RowCheckError<
	Name extends string,
	Row,
	ArgsRes extends readonly SqlTypeShape[],
	Args extends readonly unknown[],
	Db extends JsqlDatabaseShape,
	L extends string,
> =
	CatalogArityError<Row, ArgsRes, L> extends infer Arity extends DbtyperErrorShape
		? Arity
		: CatalogArgTypeError<Row, ArgsRes, Args, Name> extends infer Typed extends DbtyperErrorShape
			? Typed
			: IsTableRow<Row> extends true
				? null
				: EnumPeerCheck<Db, L, ArgsRes, Args>

/**
 * The value of a checked row: without OVER a window-only row is an error; with OVER only a window-capable row is a
 * call, and a JSON aggregate with OVER (JSON-5) is never grouped.
 */
type RowCallResult<
	Name extends string,
	Row,
	ArgsRes extends readonly SqlTypeShape[],
	Args extends readonly unknown[],
	Db,
	Place extends CallPlace,
	L extends string,
	C extends FunctionCatalogFacts,
> = Place extends "window"
	? IsWindowCapableRow<Row> extends true
		? Row extends readonly [unknown, string, "json-aggregate", ...unknown[]]
			? CallResult<C, Row, ArgsRes, false, Db, Name, Args>
			: CatalogRowResult<C, Row, ArgsRes>
		: UnknownFunction<Db, C, Name, L>
	: Row extends WindowOrJsonRow // one test for both (JSON-16: no cost for other rows)
		? IsWindowOnlyRow<Row> extends true
			? FormatError<Errors["WINDOW_FUNCTION_REQUIRES_OVER_CLAUSE"], [Name]>
			: CallResult<C, Row, ArgsRes, Place extends "grouped" ? true : false, Db, Name, Args>
		: CatalogRowResult<C, Row, ArgsRes, Place extends "grouped" ? true : false>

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
	Place extends CallPlace,
	L extends string,
	C extends FunctionCatalogFacts,
	Err,
> =
	ResolveJsonArgsList<Args, Db, Scope, Params> extends infer Rows
		? Rows extends DbtyperErrorShape
			? Err
			: Rows extends readonly SqlTypeShape[]
				? CatalogRow<C, L, Args["length"]> extends infer Row
					? Place extends "window"
						? IsWindowCapableRow<Row> extends true
							? CallResult<C, Row, Rows, false, Db, Name, Args>
							: UnknownFunction<Db, C, Name, L>
						: CallResult<C, Row, Rows, Place extends "grouped" ? true : false, Db, Name, Args>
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

/**
 * FN-1; SQLT-52, PGT-34: a name of the other dialect's catalog names its replacement. Every caller is behind the
 * PGT-55 extension test of {@link ResolveCatalogFunctionCall}, so a pgvector name never gets here.
 */
type UnknownFunction<
	Db,
	C extends FunctionCatalogFacts,
	Name extends string,
	L extends string,
> = L extends keyof C["hints"]
	? C["hints"][L] extends infer Hint extends string | { note: string }
		? FormatError<
				Errors["UNKNOWN_FUNCTION"],
				[
					Hint extends { note: infer Note extends string }
						? `${Name}. ${Note}` // PGT-64: a sentence of its own
						: Hint extends ""
							? Name
							: `${Name}. ${Name}() is ${OtherDialectTitle<Db>}-only${PgHint<Hint & string>}`,
				]
			>
		: never
	: FormatError<Errors["UNKNOWN_FUNCTION"], [Name]>

/**
 * CORE-2, CORE-30: nullability of a function call on top of its base result type. An aggregate is resolved as grouped
 * (each group holds a row) in the select list of a SELECT with a qualifying GROUP BY (`groupedRows` on `Db`, set by
 * `GroupedSelectResult` in parse-select-grouped-rows.ts for its second pass over the list), unless the call has
 * FILTER (`Filtered`); a windowed call never is.
 *
 * Why a flag on `Db` and not a parameter: the flag must reach every call of the list at any depth of the expression
 * (`coalesce(max(a), 0)`, `json_build_object('m', max(a))`), and `Db`, `Scope` and `Params` are the only things the
 * expression resolvers thread; a parameter would be one more on all of them (about 70 call sites), and their caches
 * split on the second pass either way. A subquery of the list does not inherit it: subqueries are parsed with the
 * environment of the list's parse, before this pass (test/dialects/core-30-grouped-rows-subquery-372.test-d.ts).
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
	InFrom extends true
		? "from"
		: Db extends { groupedRows: true }
			? Filtered extends true
				? "value"
				: "grouped"
			: "value"
>

export type ResolveWindowFunction<
	Name extends string,
	Args extends readonly (ScalarExprAst | { kind: "star" })[],
	Db extends JsqlDatabaseShape,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape = EmptyExpressionParams,
> = ResolveCatalogFunctionCall<Name, Args, Db, Scope, Params, "window">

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
