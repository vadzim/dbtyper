/**
 * Comparison classes (EXPR-26, PGT-16): which SQL types may be compared, combined or assigned. Facts are data:
 * add a type name to {@link ComparisonClassOfType}, or a class to {@link StringLiteralClasses}; no parser condition.
 * This table is the one list of the numeric type names ("is it a number": class "numeric"); which of two numeric types
 * is the wider is the `numericOrder` fact of the dialect (src/core/dialect.ts).
 */
import type { SqlTypeShape } from "./sql-type-shape.ts"

/** The class of a (lower-case, non-array) SQL type name; a name that is not here is class "unknown" (compatible with all). */
type ComparisonClassOfType = {
	integer: "numeric"
	int: "numeric"
	int2: "numeric"
	int4: "numeric"
	int8: "numeric"
	smallint: "numeric"
	bigint: "numeric"
	real: "numeric"
	float4: "numeric"
	float8: "numeric"
	"double precision": "numeric"
	numeric: "numeric"
	decimal: "numeric"
	number: "numeric"
	float: "numeric"
	"integer or real": "numeric" // CORE-21: a SQLite choice of INTEGER and REAL (src/core/dialect-types.ts)
	boolean: "boolean"
	bool: "boolean"
	text: "text"
	varchar: "text"
	"character varying": "text"
	char: "text"
	character: "text"
	bpchar: "text"
	name: "text"
	citext: "text"
	uuid: "uuid"
	date: "datetime"
	time: "datetime"
	timetz: "datetime"
	"time with time zone": "datetime"
	"time without time zone": "datetime"
	timestamp: "datetime"
	timestamptz: "datetime"
	"timestamp with time zone": "datetime"
	"timestamp without time zone": "datetime"
}

/** One class per enum (EXPR-26): its schema and name (`arg` of an enum shape, src/parser/parse-sql-type-words.ts). */
type EnumClass<S extends SqlTypeShape> = S["arg"] extends readonly [infer N extends string, infer Sc extends string]
	? `enum:${Sc}.${N}`
	: "enum:"

/**
 * The classes, besides text, that an untyped string literal fits without a cast (PGT-16); for an enum the literal
 * must also be one of its labels (PGT-14), for a boolean one of PostgreSQL's boolean spellings (PGT-41;
 * src/parser/parse-enum-checks.ts). Types of class "unknown" (interval, inet, json[b], …) take it anyway. A string
 * literal against a numeric class stays an error.
 */
export type StringLiteralClasses = "uuid" | "datetime" | "boolean" | `enum:${string}`

/**
 * Classes compatible with every class: "unknown" (a name not in {@link ComparisonClassOfType}) and "affinity", a value
 * that is text or a number by the dialect's storage rules (SQLite's NUMERIC affinity, the `comparisonClasses` fact of
 * src/core/dialect.ts; #195).
 */
export type AnyComparisonClass = "unknown" | "affinity"

/**
 * The class of a SQL type name, an array of a class for `T[]`. `Classes` is the dialect's `comparisonClasses` fact
 * (`ComparisonClassesOf<Db>`): the names whose class differs in that dialect; `{}` reads the shared table only.
 */
export type SqlComparisonClass<Sql extends string, Classes = {}> = Sql extends keyof Classes
	? Classes[Sql]
	: Sql extends `${infer Base}[]`
		? `array_${SqlComparisonClass<Base>}`
		: Sql extends keyof ComparisonClassOfType
			? ComparisonClassOfType[Sql]
			: "unknown"

/** The class of a shape: its type name's class, or the class of its enum. */
export type ShapeComparisonClass<S extends SqlTypeShape, Classes = {}> = S["type"] extends "enum"
	? EnumClass<S>
	: SqlComparisonClass<S["type"], Classes>

/**
 * The common type of two branches (set-operation columns, CASE results) when one is of class "affinity" and the other
 * text or a number: the affinity one, since its values are text or numbers (SQLite NUMERIC with TEXT is
 * `number | string`, #205); `never` when the rule does not apply (also for `Classes = {}`, a dialect without it).
 */
export type AffinityCommonType<L extends SqlTypeShape, R extends SqlTypeShape, Classes> = [keyof Classes] extends [
	never,
]
	? never
	: ShapeComparisonClass<L, Classes> extends infer CL
		? ShapeComparisonClass<R, Classes> extends infer CR
			? CL extends "affinity"
				? CR extends "affinity" | "text" | "numeric"
					? L
					: never
				: CR extends "affinity"
					? CL extends "text" | "numeric"
						? R
						: never
					: never
			: never
		: never
