/**
 * Core SQL type shape - replaces string-based type representation.
 *
 * All SQL types are now represented as structured objects with:
 * - type: the base type name (lowercase, space-separated)
 * - arg: type-specific argument (null for simple types, number for VARCHAR(n), nested shape for arrays, etc.);
 *   a `json` / `jsonb` value with a structural JSON type (JSON-2) has `arg: { json: T }`, `T` the TS type of the
 *   parsed value ({@link SqlJson}); with `arg: null` it is `JsonValue` (PGT-11)
 * - nullable: whether the type allows NULL values
 */
export type SqlTypeShape = {
	type: string
	arg: unknown
	nullable: boolean
}

/**
 * Helper constructors for common types
 */

/** Create a non-nullable SQL type */
export type SqlType<T extends string, A = null> = {
	type: T
	arg: A
	nullable: false
}

/**
 * A type shape of its three parts. #192: use it (not an object type written in place) for a shape that is built
 * inside a conditional type and stored in the schema state, see `ReplaceProp` (src/core/type-utils.ts).
 */
export type SqlTypeOf<T extends string, A, N extends boolean> = {
	type: T
	arg: A
	nullable: N
}

/** Make a type NOT NULL (the counterpart of {@link Nullable}) */
export type NonNull<T extends SqlTypeShape> = {
	type: T["type"]
	arg: T["arg"]
	nullable: false
}

/** Make a type nullable */
export type Nullable<T extends SqlTypeShape> = {
	type: T["type"]
	arg: T["arg"]
	nullable: true
}

/**
 * Common type constants
 */

export type SqlText = SqlType<"text">
export type SqlInteger = SqlType<"integer">
export type SqlBigint = SqlType<"bigint">
export type SqlBoolean = SqlType<"boolean">
export type SqlNull = { type: "null"; arg: null; nullable: true }
export type SqlUnknown = SqlType<"unknown">

/**
 * Array type constructor
 */
export type SqlArray<Element extends SqlTypeShape> = {
	type: "array"
	arg: Element
	nullable: false
}

/**
 * JSON-2: a `json` / `jsonb` value whose structural JSON type is the TS type `T` (what `JSON.parse` of the text
 * returns, values inside typed per JSON-1). The TS type is computed when the expression is resolved (it does not
 * depend on the driver's type map: PostgreSQL writes the JSON text) and read unchanged by sql-to-ts-conversion.ts.
 */
export type SqlJson<Base extends string, T, N extends boolean = false> = {
	type: Base
	arg: { json: T }
	nullable: N
}
