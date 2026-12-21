import type { DialectFact } from "../core/dialect.ts"
import type { CatalogRow } from "./function-catalog.ts"
import type { JsonValue } from "../core/json-value.ts"
import type { JsqlEnumLabelUnion } from "../core/jsql-utils.ts"
import type { SqlJson, SqlTypeOf, SqlTypeShape } from "../core/sql-type-shape.ts"
import type { Errors, FormatError } from "../dbtyper-error.ts"

/**
 * Typed JSON (product/json.md). A `json` / `jsonb` value carries its structural JSON type as a TS type in the shape's
 * `arg` (`{ json: T }`, {@link SqlJson}); `arg: null` is `JsonValue` (PGT-11). This file computes `T`:
 * {@link SqlJsonType} is the JSON type of any SQL value (JSON-1), {@link JsonBuildResult} the result of the
 * JSON-building calls, whose catalog rows have the result code `"<base>/<build>"` (`"json/object"`, …).
 */

/**
 * JSON-1: the TS type of a SQL value of shape `S` inside JSON (what PostgreSQL writes into the JSON text, not the
 * driver's column type), `| null` when the value is nullable. `Ast`: the value's expression, so that a bare string
 * literal keeps its literal type (`'dark'` → `"dark"`).
 */
export type SqlJsonType<Db, S extends SqlTypeShape, Ast = null> = S["nullable"] extends true
	? JsonTypeNonNull<Db, S, Ast> | null
	: JsonTypeNonNull<Db, S, Ast>

type JsonTypeNonNull<Db, S extends SqlTypeShape, Ast> = S["type"] extends "null"
	? null
	: Ast extends { kind: "string"; value: infer V extends string }
		? Ast extends { blob: true }
			? string
			: V
		: S["arg"] extends { json: infer J } // a json value is embedded with its own JSON type (JSON-2)
			? S["type"] extends "text" // JSON-13: JSON text, embedded only straight from a JSON call or `->`
				? EmbedsJsonText<Db, Ast> extends true
					? J
					: string
				: J
			: S["type"] extends "json" | "jsonb"
				? JsonValue
				: S["type"] extends "array" // PGT-12: nested per dimension
					? S["arg"] extends SqlTypeShape
						? readonly SqlJsonType<Db, S["arg"]>[]
						: readonly JsonValue[]
					: S["type"] extends "enum" // PGT-13
						? JsqlEnumLabelUnion<Db, S["arg"]>
						: S["type"] extends "text"
							? EmbedsJsonText<Db, Ast> extends true
								? JsonValue // JSON-13: `json('…')`, `json_set(…)`: JSON of no known shape
								: string
							: DialectFact<Db, "jsonValues"> extends infer T
								? S["type"] extends keyof T
									? T[S["type"]]
									: T["else" & keyof T]
								: never

/**
 * JSON-13: whether JSON text is embedded as JSON (SQLite keeps the JSON subtype only on a value that comes straight
 * from a JSON function or `->`), not as a quoted string: the expression is a call whose catalog row is a JSON call
 * (kind `json` / `json-aggregate`) or a `->`. A column, a subquery, a CTE or view column has lost the subtype.
 */
type EmbedsJsonText<Db, Ast> = Ast extends { kind: "custom_op"; op: "->" }
	? true
	: Ast extends { kind: "function_call"; name: infer N extends string; args: infer A extends readonly unknown[] }
		? CatalogRow<DialectFact<Db, "functionCatalog">, Lowercase<N>, A["length"]> extends readonly [
				string,
				string,
				"json" | "json-aggregate",
				...unknown[],
			]
			? true
			: false
		: false

/**
 * The result of a JSON-building call whose catalog row has the result code `Base/Build` (JSON-3, JSON-4):
 * `Name` the function as written (for messages), `Args` the argument expressions, `Res` their resolved shapes,
 * `N` the call's nullability from the row. A `VARIADIC` argument gives `JsonValue` (no shape).
 */
export type JsonBuildResult<
	Db,
	Base extends string,
	Build extends string,
	Name extends string,
	Args extends readonly unknown[],
	Res extends readonly SqlTypeShape[],
	N extends boolean,
> = Args extends readonly [...unknown[], { variadic: true }]
	? SqlTypeOf<Base, null, N>
	: Base extends "text"
		? JsonTextBuildResult<Db, Build, Name, Args, Res, N>
		: JsonValueBuildResult<Db, Base, Build, Name, Args, Res, N>

/**
 * JSON-13: a SQLite JSON call (base `text`: the result is JSON text). A BLOB value is 2516 (SQLite rejects it); `parse`
 * (`json(x)`) keeps the JSON type its argument has, `edit` (`json_set`, …) has none; the rest as on PostgreSQL.
 */
type JsonTextBuildResult<
	Db,
	Build extends string,
	Name extends string,
	Args extends readonly unknown[],
	Res extends readonly SqlTypeShape[],
	N extends boolean,
> = Build extends "parse" | "edit"
	? Build extends "parse"
		? Res extends readonly [{ arg: { json: infer J } }, ...unknown[]]
			? SqlJson<"text", J, N>
			: SqlTypeOf<"text", null, N>
		: SqlTypeOf<"text", null, N>
	: "blob" extends Res[number]["type"]
		? FormatError<Errors["JSON_BLOB_VALUE"], [Lowercase<Name>]>
		: JsonValueBuildResult<Db, "text", Build, Name, Args, Res, N>

type JsonValueBuildResult<
	Db,
	Base extends string,
	Build extends string,
	Name extends string,
	Args extends readonly unknown[],
	Res extends readonly SqlTypeShape[],
	N extends boolean,
> = Build extends "object"
	? JsonObjectOf<Db, Name, Args, Res> extends infer T
		? T extends { __sql_parser_error__: string }
			? T
			: SqlJson<Base, T, N>
		: never
	: Build extends "array"
		? SqlJson<Base, JsonTupleOf<Db, Args, Res>, N>
		: JsonOneArgResult<Db, Base, Build, Args, Res, N>

/**
 * The calls that read their first argument (and, for `object-agg`, the second): `agg` (`json_agg(x)`, JSON-5) is
 * `readonly X[]`, `object-agg` (`json_object_agg(k, v)`) `{ [key: string]: V }`, `to` (`to_json(x)`, `row_to_json(r)`,
 * JSON-7) the JSON type of `x`, `of-array` (`array_to_json(arr)`) the element's array. Arguments after those read
 * (the `ORDER BY` terms inside an aggregate, the `pretty` flag of `row_to_json`) do not matter.
 */
type JsonOneArgResult<
	Db,
	Base extends string,
	Build extends string,
	Args extends readonly unknown[],
	Res extends readonly SqlTypeShape[],
	N extends boolean,
> = Res extends readonly [infer A extends SqlTypeShape, ...infer Rest extends readonly SqlTypeShape[]]
	? Args extends readonly [infer AstA, ...infer AstRest]
		? Build extends "agg"
			? SqlJson<Base, readonly SqlJsonType<Db, A, AstA>[], N>
			: Build extends "object-agg"
				? Rest extends readonly [infer V extends SqlTypeShape, ...unknown[]]
					? SqlJson<Base, { [key: string]: SqlJsonType<Db, V, AstRest[0 & keyof AstRest]> }, N>
					: SqlTypeOf<Base, null, N>
				: Build extends "to"
					? A["arg"] extends { json: unknown }
						? SqlJson<Base, JsonTypeNonNull<Db, A, AstA>, N>
						: A["type"] extends "json" | "jsonb"
							? SqlTypeOf<Base, null, N> // `JsonValue` in, `JsonValue` out
							: SqlJson<Base, JsonTypeNonNull<Db, A, AstA>, N>
					: A["type"] extends "array" // `array_to_json(arr)`
						? SqlJson<Base, JsonTypeNonNull<Db, A, null>, N>
						: SqlTypeOf<Base, null, N>
		: SqlTypeOf<Base, null, N>
	: SqlTypeOf<Base, null, N>

/** JSON-4: `json_build_array(a, b, …)` → `readonly [A, B, …]`. */
type JsonTupleOf<
	Db,
	Args extends readonly unknown[],
	Res extends readonly SqlTypeShape[],
	Acc extends readonly unknown[] = [],
> = Args extends readonly [infer A, ...infer AR]
	? Res extends readonly [infer S extends SqlTypeShape, ...infer RR extends readonly SqlTypeShape[]]
		? JsonTupleOf<Db, AR, RR, [...Acc, SqlJsonType<Db, S, A>]>
		: readonly [...Acc]
	: readonly [...Acc]

type ArgumentCount<N extends number> = N extends 1 ? "1 argument" : `${N} arguments`

/**
 * JSON-3: `json_build_object(k1, v1, …)` with string-literal keys → `{ k1: V1; … }` (a repeated key keeps the last
 * value's type); any other key → `{ [key: string]: JsonValue }`. An odd argument count is 3630, a NULL literal key 3631.
 */
type JsonObjectOf<
	Db,
	Name extends string,
	Args extends readonly unknown[],
	Res extends readonly SqlTypeShape[],
> = `${Args["length"]}` extends `${"" | number}${1 | 3 | 5 | 7 | 9}`
	? FormatError<Errors["JSON_OBJECT_ODD_ARGUMENTS"], [Lowercase<Name>, ArgumentCount<Args["length"]>]>
	: JsonObjectPairs<Db, Name, Args, Res, {}, false>

type JsonObjectPairs<
	Db,
	Name extends string,
	Args extends readonly unknown[],
	Res extends readonly SqlTypeShape[],
	Acc,
	Indexed extends boolean,
> = Args extends readonly [infer K, infer V, ...infer AR]
	? Res extends readonly [SqlTypeShape, infer VS extends SqlTypeShape, ...infer RR extends readonly SqlTypeShape[]]
		? K extends { kind: "sql_null" }
			? FormatError<Errors["JSON_OBJECT_NULL_KEY"], [Lowercase<Name>]>
			: K extends { kind: "string"; value: infer Key extends string }
				? JsonObjectPairs<Db, Name, AR, RR, WithKey<Acc, Key, SqlJsonType<Db, VS, V>>, Indexed>
				: JsonObjectPairs<Db, Name, AR, RR, Acc, true>
		: never
	: Indexed extends true
		? { [key: string]: JsonValue }
		: { [P in keyof Acc]: Acc[P] }

/** `Acc` with the property `K` set to `V`, in the order written; a repeated key takes the last value (as `JSON.parse`). */
type WithKey<Acc, K extends string, V> = K extends keyof Acc
	? { [P in keyof Acc]: P extends K ? V : Acc[P] }
	: Acc & { [P in K]: V }
