import type { SqlTypeShape } from "../core/sql-type-shape.ts"
import type { FunctionCatalogFacts } from "../core/dialect-statement-facts.ts"
import type { Dec } from "../core/type-utils.ts"
import type { DeclaredRowByCount, IsDeclaredFunction } from "./declared-functions.ts"

/**
 * The function catalog grammar shared by the dialects (#116 item 4). A dialect's data file (`SqliteFunctions`,
 * `PostgresFunctions`) is one row per function name (SQLite: `name/N` for exactly N arguments); the dialect fact
 * `functionCatalog` ({@link FunctionCatalogFacts}, called `C` below) holds the table (`rows`) and ONE resolver (`ResolveCatalogFunctionCall` in
 * resolve-function.ts) reads it. A row is `[result, nulls, kind, arity, params, args?]`:
 *
 * - `result`: a type name of the dialect's type map, or a code (`arg` the type of the first argument, `arg2` of the
 *   second, `common` the common type of all arguments, `common-tail` of all but the first, `numeric-or-double` (`numeric` when an argument is, else `double precision`), `at-time-zone` (timestamptz ↔ timestamp, time → timetz, #250), `first-value` the first
 *   argument that is not a NULL literal (a wider numeric later one wins, #330), `sum`/`avg` per argument type, `array-of-arg`, `text[]`, and the array
 *   functions `array-length`, `array-append`, `array-prepend`, `unnest`, which can give their own error, FN-19…FN-21), the `op-…` codes of operator rows (function-catalog-operators.ts, #281), or `<base>/<build>` (`json/object`,
 *   `jsonb/array`, …, with kind `"json"`): a JSON-building call with a structural JSON type (resolve-json.ts); base
 *   `text` is SQLite's JSON text (`text/object`, `text/parse`, …, JSON-13).
 * - `nulls` (CORE-2): the names of {@link IsResultNullable}.
 * - `kind`: `"scalar"`, `"aggregate"` (also valid before OVER and in a grouped query as an aggregate), `"window"`
 *   (needs OVER) or `"table"` (a table-valued function: a FROM item only, elsewhere unknown as in the engine; its
 *   columns are the `tables` row of the same name, its `result` is unused; SQLT-69…SQLT-72), or `"json"` (a JSON-building
 *   scalar, JSON-3, JSON-4, JSON-7: its `<base>/<build>` result is typed by `JsonBuildResult`; the resolver tests this kind
 *   together with `"window"`, so other rows pay nothing, JSON-16), or `"json-aggregate"` (`json_agg` and the like, JSON-5: an aggregate
 *   in every respect, grouping, FILTER, OVER and CORE-30 nullability, whose result is typed by `JsonBuildResult` too).
 * - `arity`: `null` (any count), a key of `ArityRules` (function-catalog-arity.ts), or `"star"`: any count, and `*`
 *   is its argument (`count(*)`, FCAT-8: the resolver reads this column, not the name).
 * - `params`: the SQL type a parameter gets as argument N (CORE-6: a tuple of types by position, or `{ head; cycle }`:
 *   the `head` types, then the `cycle` types repeated, SQLT-75), `"peer"` (the type
 *   of another argument), or `null` (a parameter there is not typed).
 * - `args` (optional, #302, #334): the kind of value argument N must be, a key of `ArgKinds` (function-catalog-arg-types.ts),
 *   `null` for a position that is not checked; a row without it checks no argument type. `"fts5-table"` (SQLT-61) in
 *   the first position is checked before the arguments are resolved: the table-name column of an FTS5 table
 *   (resolve-fts5.ts).
 *
 * This file holds the row lookup and row predicates; the argument-count rules are in function-catalog-arity.ts and the
 * result codes and nullability names in function-catalog-result.ts.
 */

type CatalogKey<Cat, L extends string, N extends number> = `${L}/${N}` extends keyof Cat
	? `${L}/${N}`
	: L extends keyof Cat
		? L
		: never

/**
 * The row of function `L` called with `N` arguments in the catalog `C`, or `never`. A declared function (`declared`,
 * FN-36, src/parser/declared-functions.ts) gives the first overload whose count fits (FN-40), else its first one; a
 * built-in name stays the built-in (FN-44, FN-53).
 */
export type CatalogRow<C extends FunctionCatalogFacts, L extends string, N extends number> =
	IsBuiltinFunction<C, L> extends true
		? CatalogKey<C["rows"], L, N> extends infer K extends keyof C["rows"]
			? C["rows"][K]
			: never
		: C extends { declared: infer D }
			? L extends keyof D
				? DeclaredRowByCount<D[L], N> extends infer Row
					? [Row] extends [never]
						? D[L] extends readonly [infer First, ...unknown[]]
							? First
							: never
						: Row
					: never
				: never
			: never

/** Whether `L` is a built-in function of the catalog `C` (with any argument count). */
export type IsBuiltinFunction<C extends FunctionCatalogFacts, L extends string> = L extends keyof C["rows"]
	? true
	: [Extract<keyof C["rows"], `${L}/${number}`>] extends [never] // a `name/N` row for any N (PGT-62: `ts_rank/2…4`)
		? false
		: true

/** Whether `L` is a function of the catalog `C`: a built-in, or declared by the chain (FN-36, FN-47). */
export type IsCatalogFunction<C extends FunctionCatalogFacts, L extends string> =
	IsBuiltinFunction<C, L> extends true ? true : IsDeclaredFunction<C, L>

/** Whether the row is a table-valued function (a FROM item only). */
export type IsTableRow<Row> = Row extends readonly [unknown, string, "table", ...unknown[]] ? true : false

/** Whether the row needs an OVER clause. */
export type IsWindowOnlyRow<Row> = Row extends readonly [unknown, string, "window", ...unknown[]] ? true : false

/** Whether the row may be used before OVER (an aggregate or a window function). */
export type IsWindowCapableRow<Row> = Row extends readonly [
	unknown,
	string,
	"aggregate" | "json-aggregate" | "window",
	...unknown[],
]
	? true
	: false

/**
 * Whether a call `L(...N arguments)` is an aggregate (the `"aggregate"` kind of its row in the catalog of the
 * chain's dialect: only SQLite overloads by argument count, `max(a, b)` is the scalar there).
 */
export type IsAggregateCall<D extends FunctionCatalogFacts, L extends string, N extends number> = IsAggregateRow<
	CatalogRow<D, L, N>
>

type IsAggregateRow<Row> = [Row] extends [never]
	? false
	: Row extends readonly [unknown, string, "aggregate" | "json-aggregate", ...unknown[]]
		? true
		: false

/**
 * #400: whether a call `L(...N arguments)` is an aggregate whose row says `non-null` (`count`: a result for every
 * group and for no rows too, CORE-2), read from the catalog, not from the function's name.
 */
export type IsNonNullAggregateCall<D extends FunctionCatalogFacts, L extends string, N extends number> =
	CatalogRow<D, L, N> extends readonly [unknown, "non-null", "aggregate", ...unknown[]] ? true : false

/**
 * CORE-6: the SQL type a parameter gets as argument `Index` of a call; `never` when the row gives none. `"peer"`
 * rows are handled by the caller ({@link IsPeerTypedRow}).
 */
export type RowArgType<Row, Index extends number> = Row extends readonly [
	unknown,
	string,
	string,
	unknown,
	infer P,
	...unknown[],
]
	? P extends { head: infer H extends readonly unknown[]; cycle: infer C extends readonly SqlTypeShape[] }
		? CycleArgType<H, C, Index>
		: P extends readonly unknown[]
			? `${Index}` extends keyof P
				? P[`${Index}` & keyof P] extends infer S extends SqlTypeShape
					? S
					: never
				: never
			: never
	: never

/**
 * SQLT-75: the type at position `Index` of a repeating `params` entry `{ head; cycle }`: the `head` types by position,
 * then the `cycle` types again and again (the role of `json_set`'s 4th argument is that of its 2nd).
 */
type CycleArgType<
	H extends readonly unknown[],
	C extends readonly SqlTypeShape[],
	Index extends number,
	Rest extends readonly unknown[] = C,
> = H extends readonly [unknown, ...infer HT]
	? Index extends 0
		? H[0] extends infer S extends SqlTypeShape
			? S
			: never
		: CycleArgType<HT, C, Dec<Index>, C>
	: Index extends 0
		? Rest[0] extends infer S extends SqlTypeShape
			? S
			: never
		: Rest extends readonly [unknown, ...infer RT]
			? CycleArgType<[], C, Dec<Index>, RT extends readonly [] ? C : RT>
			: never

/** A row whose arguments all share one type: a parameter takes the type of another argument. */
export type IsPeerTypedRow<Row> = Row extends readonly [string, string, string, unknown, "peer", ...unknown[]]
	? true
	: false
