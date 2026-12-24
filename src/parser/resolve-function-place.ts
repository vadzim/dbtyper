import type { FunctionCatalogFacts } from "../core/dialect-statement-facts.ts"
import type { JsonLiteralArgs } from "../core/json-shape-union.ts"
import type { SqlTypeShape } from "../core/sql-type-shape.ts"
import type { Errors, FormatError } from "../dbtyper-error.ts"
import type { CatalogRowResult } from "./function-catalog-result.ts"
import type { UnknownFunction } from "./resolve-function-unknown.ts"
import type { JsonBuildResult } from "./resolve-json.ts"

/**
 * Where a call stands, the one context the resolver reads: `value` an expression; `grouped` an aggregate in the select
 * list of a SELECT with a qualifying GROUP BY, without FILTER (each group holds a row, CORE-30); `window` a call with
 * an OVER clause; `from` a FROM item (a table-valued function, kind "table", is one only there, SQLT-72, PGT-54).
 */
export type CallPlace = "value" | "grouped" | "window" | "from"

/**
 * What a checked row of each kind (the `kind` column, function-catalog.ts; FCAT-3) is at each place: `call` its
 * result, `needs-over` the window-function error, `unknown` FN-1, as in the engine. A new kind is a new entry (#343).
 * Only a table row reaches this step in FROM, and it never does (its value is resolved before, SQLT-72); `from` is
 * listed so that every place is a key.
 */
interface KindPlaces {
	scalar: { value: "call"; grouped: "call"; window: "unknown"; from: "call" }
	aggregate: { value: "call"; grouped: "call"; window: "call"; from: "call" }
	window: { value: "needs-over"; grouped: "needs-over"; window: "call"; from: "call" }
	json: { value: "call"; grouped: "call"; window: "unknown"; from: "call" }
	"json-aggregate": { value: "call"; grouped: "call"; window: "call"; from: "call" } // JSON-5: an aggregate in every respect
}

/**
 * The value of a checked row at `Place` ({@link KindPlaces}); a call with OVER is never grouped. `ArgsRes` are the
 * resolved arguments, `Args` their ASTs. A row whose kind no entry lists is a call.
 */
export type RowCallResult<
	Name extends string,
	Row,
	ArgsRes extends readonly SqlTypeShape[],
	Args extends readonly unknown[],
	Db,
	Place extends CallPlace,
	L extends string,
	C extends FunctionCatalogFacts,
> = PlaceOutcomes<Name, Row, ArgsRes, Args, Db, Place, L, C>[Row extends readonly [
	unknown,
	string,
	infer K extends keyof KindPlaces,
	...unknown[],
]
	? KindPlaces[K][Place]
	: "call"]

/** What each outcome of {@link KindPlaces} gives; an interface, so only the outcome a row reaches is instantiated. */
interface PlaceOutcomes<
	Name extends string,
	Row,
	ArgsRes extends readonly SqlTypeShape[],
	Args extends readonly unknown[],
	Db,
	Place extends CallPlace,
	L extends string,
	C extends FunctionCatalogFacts,
> {
	call: Row extends JsonResultRow
		? JsonCallResult<C, Row, ArgsRes, Place extends "grouped" ? true : false, Db, Name, Args>
		: CatalogRowResult<C, Row, ArgsRes, Place extends "grouped" ? true : false>
	"needs-over": FormatError<Errors["WINDOW_FUNCTION_REQUIRES_OVER_CLAUSE"], [Name]>
	unknown: UnknownFunction<Db, C, Name, L>
}

/**
 * A row whose result needs the call's ASTs: a JSON-building scalar (kind `json`, result code `"<base>/<build>"`), a
 * JSON aggregate (`json-aggregate`) or COALESCE (`first-value`: its string literals are JSON values when it gives json,
 * JSON-8). One test for all of them, so other rows pay nothing (JSON-16).
 */
type JsonResultRow =
	readonly [unknown, string, "json" | "json-aggregate", ...unknown[]] | readonly ["first-value", ...unknown[]]

/**
 * A JSON-building row (result code `"<base>/<build>"`, e.g. `"json/object"`) gives a structural JSON type
 * (resolve-json.ts, JSON-3, JSON-4) with the row's nullability; a `first-value` row that gives json reads its string
 * literals as JSON values (JSON-5, JSON-8).
 */
type JsonCallResult<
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
				? CatalogRowResult<C, Row, JsonLiteralArgs<ArgsRes, Args>, Grouped>
				: R
			: R
		: never
