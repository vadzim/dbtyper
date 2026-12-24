/**
 * SQL to TypeScript type conversion utilities.
 *
 * This module contains all logic for converting SQL type strings to TypeScript types.
 * It is imported only by sql-query-types.ts and sql-select-result-helper.ts.
 *
 * DO NOT import this module from parsers or anywhere else: parsers work on SQL type names, not TypeScript types.
 */

import type { DriverConfig } from "./sql-database.ts"
import type { SqlTypeShape } from "./sql-type-shape.ts"
import type { Errors, FormatError } from "../dbtyper-error.ts"
import type { Dialects } from "./dialect.ts"
import type { JsqlEnumLabelUnion } from "./jsql-utils.ts"
import type { JsonText } from "./json-types.ts"

/**
 * Maps a SqlTypeShape to its corresponding TypeScript type using the scalarTypes map.
 *
 * @example
 * SqlTypeShapeToTs<{ type: "text"; arg: null; nullable: false }, { text: string }> // => string
 * SqlTypeShapeToTs<{ type: "integer"; arg: null; nullable: false }, { integer: number }> // => number
 * SqlTypeShapeToTs<{ type: "array"; arg: { type: "text"; arg: null; nullable: false }; nullable: false }, { text: string }> // => readonly string[]
 * SqlTypeShapeToTs<{ type: "text"; arg: null; nullable: true }, { text: string }> // => string | null
 */
export type SqlTypeShapeToTs<Shape extends SqlTypeShape, ScalarMap extends Record<string, unknown>, Db = never> =
	// TYPE-7, TYPE-8: a nullable shape (column without NOT NULL, or an expression the SEL/EXPR rules make
	// nullable) is typed `T | null`; for an array the nullability is that of the whole array (`readonly X[] | null`).
	Shape["nullable"] extends false
		? SqlTypeShapeToTsNonNull<Shape, ScalarMap, Db>
		: SqlTypeShapeToTsNonNull<Shape, ScalarMap, Db> | null

type SqlTypeShapeToTsNonNull<
	Shape extends SqlTypeShape,
	ScalarMap extends Record<string, unknown>,
	Db,
> = Shape["arg"] extends null // most values: one lookup (JSON-16: the tests below cost nothing for them)
	? Shape["type"] extends keyof ScalarMap // STMT-2: a quoted "Date" is not date (#258)
		? ScalarMap[Shape["type"]]
		: Shape["type"] extends "null" // CORE-5: the literal NULL alone is typed `null`
			? null
			: unknown
	: Shape["arg"] extends { literals: infer L } // PARAM-24: a parameter compared only with literals in a CASE
		? L
		: Shape["arg"] extends { choice: infer U } // CORE-21: a SQLite choice of unlike types, the union of theirs (#414)
			? ScalarMap[U & keyof ScalarMap]
			: Shape["type"] extends "array"
				? // PGT-12: nested once per dimension
					Shape["arg"] extends SqlTypeShape
					? readonly SqlTypeShapeToTs<Shape["arg"], ScalarMap, Db>[]
					: readonly unknown[]
				: Shape["type"] extends
							"enum" | "json" | "jsonb" // one test for both (JSON-16: no cost for other types)
					? Shape["arg"] extends { json: infer J } // JSON-2: a structural JSON type
						? J
						: Shape["type"] extends "enum"
							? JsqlEnumLabelUnion<Db, Shape["arg"]> // PGT-13: the union of the labels
							: ScalarMap[Shape["type"] & keyof ScalarMap] // PGT-11: JsonValue
					: Shape["type"] extends keyof ScalarMap // STMT-2: a quoted "Date" is not date (#258)
						? Shape["arg"] extends { json: infer J } // JSON-13: SQLite JSON text in a row (not a parameter)
							? ScalarMap extends { json_text: true }
								? JsonText<J>
								: ScalarMap[Shape["type"]]
							: ScalarMap[Shape["type"]]
						: unknown

/**
 * Maps a single SQL type string to its corresponding TypeScript type using the scalarTypes map.
 * Only for a column given as a bare type name; a column that is a SqlTypeShape goes through SqlTypeShapeToTs.
 *
 * @example
 * SqlTypeToTs<"text", { text: string }> // => string
 * SqlTypeToTs<"integer", { integer: number }> // => number
 * SqlTypeToTs<"unknown_type", { text: string }> // => unknown
 */
type SqlTypeToTs<SqlType extends string, ScalarMap extends Record<string, unknown>> =
	Lowercase<SqlType> extends `${infer Base}[]`
		? Base extends keyof ScalarMap
			? readonly ScalarMap[Base][]
			: readonly unknown[]
		: Lowercase<SqlType> extends infer K extends string
			? K extends keyof ScalarMap
				? ScalarMap[K]
				: unknown
			: unknown

/**
 * Converts a record of SQL types (SqlTypeShape or string) to a record of TypeScript types.
 *
 * This is used to convert the internal SQL type representation to the external TypeScript
 * representation at the query boundary.
 *
 * @example
 * SqlColumnsToTs<
 *   { id: { type: "uuid"; arg: null; nullable: false }; name: { type: "text"; arg: null; nullable: false } },
 *   { uuid: string; text: string }
 * >
 * // => { id: string; name: string }
 */
type SqlColumnsToTs<
	SqlCols extends Record<string, SqlTypeShape | string>,
	ScalarMap extends Record<string, unknown>,
	Db = never,
> = {
	[K in keyof SqlCols]: SqlCols[K] extends SqlTypeShape
		? SqlTypeShapeToTs<SqlCols[K], ScalarMap, Db>
		: SqlCols[K] extends string
			? SqlTypeToTs<SqlCols[K], ScalarMap>
			: unknown
}

/**
 * Applies SQL-to-TypeScript conversion to a SqlSelectRow result.
 *
 * Takes the SQL column types (SqlTypeShape or strings) returned by SqlSelectRow and converts them
 * to TypeScript types using the scalarTypes map. If the input is an error type,
 * it passes through unchanged.
 *
 * @example
 * ApplySqlToTsConversion<
 *   { id: { type: "uuid"; arg: null; nullable: false }; name: { type: "text"; arg: null; nullable: false } },
 *   { uuid: string; text: string }
 * >
 * // => { id: string; name: string }
 */
export type ApplySqlToTsConversion<
	Config extends DriverConfig,
	SqlColumns,
	/** The chain: enum labels are read from it (PGT-13). */
	Db = never,
> = SqlColumns extends {
	__sql_parser_error__: string
}
	? SqlColumns
	: SqlColumns extends Record<string, SqlTypeShape>
		? [FirstUnmappedSqlType<SqlColumns, Config["scalarTypes"]>] extends [never]
			? SqlColumnsToTs<SqlColumns, Config["scalarTypes"], Db>
			: FormatError<
					Errors["NO_TYPESCRIPT_TYPE_FOR_SQL_TYPE"],
					[FirstUnmappedSqlType<SqlColumns, Config["scalarTypes"]>, Dialects[Config["dialect"]]["castHint"]]
				>
		: SqlColumns

/**
 * CORE-14: the SQL type name of the first output column that has no TypeScript mapping in the driver's type map,
 * or `never` when every column maps. `null` (CORE-5) and arrays of mapped types map without a row of their own.
 */
type FirstUnmappedSqlType<
	SqlColumns extends Record<string, SqlTypeShape>,
	ScalarMap extends Record<string, unknown>,
> = {
	[K in keyof SqlColumns]: UnmappedTypeName<SqlColumns[K], ScalarMap>
}[keyof SqlColumns]

type UnmappedTypeName<
	Shape extends SqlTypeShape,
	ScalarMap extends Record<string, unknown>,
> = Shape["type"] extends keyof ScalarMap // most columns: one test (JSON-16)
	? never
	: Shape["type"] extends "null" | "enum"
		? never
		: Shape["type"] extends "array"
			? Shape["arg"] extends SqlTypeShape
				? UnmappedTypeName<Shape["arg"], ScalarMap>
				: never
			: Shape["type"]
