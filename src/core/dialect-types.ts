/**
 * Type-name rows of the dialect seam (DLCT-5, SQLT-6…SQLT-11, SQLT-15): the written type name of a column or a CAST,
 * as data per dialect. Split out of dialect.ts (MOD-1); the facts they read are the `Dialects` table there.
 */
import type { Errors, FormatError } from "../dbtyper-error.ts"
import type { DbDialectOnlyError, DialectFact } from "./dialect.ts"
import type { JsonValue } from "./json-value.ts"

/**
 * SQLT-6: the affinity SQLite derives from a declared type name (lower-case, words joined by one space), by its
 * five rules in order; SQLT-8 / SQLT-9 / SQLT-11 name exceptions that keep a name apart. The result is the type name
 * of the column's shape: a key of the SQLite driver's type map (`integer`, `real`, `text`, `numeric`, `blob`,
 * `any`).
 */
type SqliteTypeKey<Name extends string> = Name extends "any"
	? "any"
	: Name extends "boolean" | "bool"
		? "integer" // SQLT-9 (#161): a BOOLEAN column holds the integers 0/1
		: Name extends "date" | "datetime" | "timestamp" | "time" | "json"
			? "text"
			: Name extends `${string}int${string}`
				? "integer"
				: Name extends `${string}char${string}` | `${string}clob${string}` | `${string}text${string}`
					? "text"
					: Name extends `${string}blob${string}`
						? "blob"
						: Name extends `${string}real${string}` | `${string}floa${string}` | `${string}doub${string}`
							? "real"
							: "numeric"

/** DLCT-5: the type-name aliases of a `named` dialect (PostgreSQL), each with the canonical name it gets. One table. */
type NamedTypeAliases = {
	int: "integer"
	int4: "integer"
	serial: "integer"
	serial4: "integer"
	smallserial: "smallint"
	serial2: "smallint"
	int2: "smallint"
	bigserial: "bigint"
	serial8: "bigint"
	int8: "bigint"
	timestamptz: "timestamp with time zone"
	timetz: "time with time zone"
	float8: "double precision"
	float: "double precision"
	float4: "real"
	character: "char"
	bpchar: "char"
	bool: "boolean"
	"character varying": "varchar"
	decimal: "numeric"
}

/** DLCT-5: the canonical name of a written type name of a `named` dialect. */
export type NormalizeSqlTypeName<T extends string> = T extends keyof NamedTypeAliases ? NamedTypeAliases[T] : T

/** The fields of an interval type (PGT-8). */
type IntervalField = "year" | "month" | "day" | "hour" | "minute" | "second"

/**
 * PostgreSQL type names of several words (the `typeNameWords` fact): the words that may follow the name read so far
 * (lower-case, words joined by one space). A word that is not listed ends the type name (#159).
 */
export type PostgresTypeNameWords = {
	double: "precision"
	character: "varying"
	char: "varying"
	bit: "varying"
	national: "character" | "char"
	"national character": "varying"
	"national char": "varying"
	timestamp: "with" | "without"
	time: "with" | "without"
	"timestamp with": "time"
	"timestamp without": "time"
	"time with": "time"
	"time without": "time"
	"timestamp with time": "zone"
	"timestamp without time": "zone"
	"time with time": "zone"
	"time without time": "zone"
	interval: IntervalField
	"interval year": "to"
	"interval year to": "month"
	"interval day": "to"
	"interval day to": "hour" | "minute" | "second"
	"interval hour": "to"
	"interval hour to": "minute" | "second"
	"interval minute": "to"
	"interval minute to": "second"
}

/** Names of the SERIAL types (SQLT-17). */
type SerialTypeNames = "serial" | "bigserial" | "smallserial" | "serial2" | "serial4" | "serial8"

/**
 * DLCT-5: the type-name table of the chain's dialect, one place for every rule that reads a written type name
 * (casts, column types). A column type: PostgreSQL normalizes aliases, SQLite derives the affinity key from the name
 * (SQLT-6…SQLT-9). SQLT-17: a SERIAL name in a SQLite chain gives the other-dialect error instead (with a hint). Any
 * other name, a PostgreSQL one such as `uuid` or `jsonb` too, is typed by its affinity (SQLT-Q8 B).
 */
export type DialectColumnTypeName<Db, T extends string> =
	DialectFact<Db, "declaredTypes"> extends "affinity"
		? T extends SerialTypeNames
			? DbDialectOnlyError<Db, "pg-serial", T>
			: [T, Db] extends [IntegerDateNames, { dateStorage: "integer" }]
				? "integer" // SQLT-79: dates stored as Unix epoch milliseconds
				: SqliteTypeKey<T>
		: NormalizeSqlTypeName<T>

/** SQLT-79: the SQLite date type names the `dateStorage: "integer"` option types as INTEGER values. */
export type IntegerDateNames = "date" | "datetime" | "timestamp"

/**
 * DLCT-5: a CAST row of a `named` dialect: `[type of the result, guard]`. A name that is not listed is its own type
 * with no guard. Guards (EXPR-32, PostgreSQL's `pg_cast`: only `integer` and `boolean` cast to each other):
 * "no-boolean" = a boolean value cannot be cast (CANNOT_CAST_BOOLEAN_TO_INTEGER, 4503), "no-number" = a value of
 * {@link NoBooleanCastTypes} cannot be cast (CANNOT_CAST_INTEGER_TO_BOOLEAN, 4504), "none".
 */
type NamedCastRows = {
	text: ["text", "none"]
	varchar: ["text", "none"]
	char: ["text", "none"]
	integer: ["integer", "none"]
	smallint: ["integer", "no-boolean"]
	bigint: ["bigint", "no-boolean"]
	boolean: ["boolean", "no-number"]
	real: ["real", "no-boolean"]
	"double precision": ["double precision", "no-boolean"]
	numeric: ["numeric", "no-boolean"]
}

/** EXPR-32: the number types PostgreSQL has no cast to `boolean` from (`integer` has one). */
export type NoBooleanCastTypes = "smallint" | "bigint" | "numeric" | "real" | "double precision"

/**
 * DLCT-5: the CAST row of a written type name in the chain's dialect: `[type name of the result, guard, canonical
 * name]`. A `named` dialect reads {@link NamedCastRows}, keyed by the canonical name ({@link NormalizeSqlTypeName},
 * which messages use: `int8` reads `bigint`, EXPR-32), which an unlisted name gives as its type; an `affinity` dialect
 * gives the type of the name's affinity (SQLT-6), from any value.
 */
export type DialectCastRow<Db, N extends string> =
	DialectFact<Db, "declaredTypes"> extends "affinity"
		? [SqliteTypeKey<N>, "none", N]
		: NormalizeSqlTypeName<N> extends infer Norm extends string
			? Norm extends keyof NamedCastRows
				? [...NamedCastRows[Norm], Norm]
				: [Norm, "none", Norm] // #282: the canonical name (`timestamptz` is `timestamp with time zone`)
			: never

/**
 * DLCT-5: the error for a value that does not fit a column's type in INSERT / UPDATE (SQLT-43: where SQLite would
 * coerce, dbtyper names the column's storage class; elsewhere the value type is incompatible).
 */
export type ValueMismatchError<Db, Col extends string, ColType extends string> =
	DialectFact<Db, "valueMismatch"> extends "storage-class"
		? FormatError<Errors["COLUMN_TYPE_MISMATCH"], [Col, Uppercase<ColType>]>
		: FormatError<Errors["INCOMPATIBLE_VALUE_TYPE_FOR_COLUMN"], [Col]>

/** SQLT-11: the only type names a STRICT table allows. */
export type SqliteStrictTypeNames = "int" | "integer" | "real" | "text" | "blob" | "any"

/** SQLT-15: the names of the rowid pseudo-columns. */
export type SqliteRowidNames = "rowid" | "oid" | "_rowid_"

/**
 * JSON-1 (the `jsonValues` fact): the TS type a value of a SQL type has inside JSON, as the engine writes it into the
 * JSON text and `JSON.parse` reads it back, whatever the driver's type map says. PostgreSQL writes only these six
 * types as JSON numbers, `boolean` as a JSON boolean, and every other type as a string of its text output (`else`);
 * `unknown` (a value dbtyper cannot type) is `JsonValue`. Enums, arrays, NULL and json values are typed by
 * src/parser/resolve-json.ts.
 */
export type PostgresJsonValues = {
	smallint: number
	integer: number
	bigint: number
	real: number
	"double precision": number
	numeric: number
	boolean: boolean
	unknown: JsonValue
	else: string
}

/**
 * JSON-13: SQLite writes INTEGER and REAL (also in big-integer mode) as JSON numbers, a boolean (an integer, SQLT-9)
 * as a number and TEXT as a string; a NUMERIC-affinity value is either (SQLT-7); a value of any storage class (SQLT-10)
 * is `JsonValue`. A BLOB is error 2516 (resolve-json.ts).
 */
export type SqliteJsonValues = {
	integer: number
	real: number
	numeric: number | string
	boolean: number
	bigint: number
	"integer or real": number
	json_number: number
	json_key: number | string
	json_value: number | string
	json_arg: number | string | null
	any: JsonValue
	else: string
}

/** PostgreSQL's numeric types, widest first (PGT-35: `integer + bigint` is `bigint`, `integer * numeric` is `numeric`). */
type PostgresNumericOrder = readonly ["double precision", "real", "numeric", "bigint", "integer", "smallint"]

/**
 * SQLT-35: with any REAL operand the result is REAL, else a NUMERIC operand makes it NUMERIC, else it is an integer;
 * "integer or real" (a chosen value, {@link SqliteNumericChoices}) stays one under arithmetic with an integer.
 */
type SqliteNumericOrder = readonly ["real", "numeric", "integer or real", "integer", "bigint"]

/**
 * CORE-21, EXPR-20 (#405): a choice (set operation, `coalesce`, `ifnull`, `iif`, two-argument `max`/`min`, CASE)
 * hands the chosen value back unchanged, so INTEGER with REAL is "integer or real": `number | bigint` in big-integer
 * mode, where the row holds `0n` for `coalesce(real_col, 0)` (checked on node:sqlite `setReadBigInts(true)`).
 * NUMERIC with REAL is NUMERIC (#411): the chosen NUMERIC value may be text, or `5n` in big-integer mode (SQLT-7).
 * `[wider][other]`, read by `NumericChoice` (src/parser/common-numeric-type.ts); arithmetic stays REAL (SQLT-35).
 * Two unlike classes are `[a][b]`, read by `CommonTypeName`: NUMERIC with TEXT is NUMERIC (SQLT-7: it holds text too,
 * #414); any other pair is the union of both (`unlikeTypes: "union"`, src/core/dialect.ts).
 */
type SqliteNumericChoices = {
	real: {
		integer: "integer or real"
		bigint: "integer or real"
		"integer or real": "integer or real"
		numeric: "numeric"
	}
	numeric: { text: "numeric" }
	text: { numeric: "numeric" }
}

/** A dialect's number facts, in its `Dialects` row and in its `functionCatalog` (src/core/dialect.ts). */
export type PostgresNumberFacts = { numericOrder: PostgresNumericOrder; numericChoices: {} }
export type SqliteNumberFacts = { numericOrder: SqliteNumericOrder; numericChoices: SqliteNumericChoices }

/**
 * #253: SQLite's fallback keywords (its parser takes them as names when nothing else fits) that the lexer reads as
 * keywords and PostgreSQL reserves; each checked in real SQLite as a column name in CREATE TABLE and a SELECT list.
 * `cast` is left out: SQLite takes it in CREATE TABLE only.
 */
export type SqliteNameKeywords = "row" | "column" | "window" | "over" | "offset" | "do" | "like" | "end"
