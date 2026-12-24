import type { SqlTypeShape } from "../core/sql-type-shape.ts"
import type { DbtyperErrorShape } from "../dbtyper-error.ts"
import type { JsonKeyType, JsonLiteralKey, JsonOf, JsonOperandName } from "./resolve-json-lookup.ts"
import type { NameErrorAt } from "./resolve-expression-ident.ts"

// `->` / `->>` with a literal key on a typed JSON value: the key lookup and 2309 are dialect-neutral
// (resolve-json-lookup.ts); this file wraps the result in the operand's kind of value. A `json` / `jsonb` operand
// (PostgreSQL, JSON-12) gives json again or text; JSON text (a TEXT shape with `arg: { json: T }`, SQLite, JSON-14)
// gives JSON text again or the property's SQL value.

/**
 * JSON-12: `->` / `->>` with a literal key on a typed JSON operand (`arg: { json: T }`); anything else is `Fallback`
 * (PGT-24). `At`: where the key is written (the operator node's `at`); 2309 points at it (#389, ERR-14). The key lookup and 2309 are in resolve-json-lookup.ts.
 */
export type PgJsonKey<Op extends string, Lv extends SqlTypeShape, R, Fallback, At = null> = Op extends "->" | "->>"
	? Lv["arg"] extends { json: infer T }
		? [unknown] extends [T]
			? Fallback
			: JsonLiteralKey<R> extends infer K extends string | number
				? [K] extends [never]
					? Fallback
					: JsonKeyType<T, K, JsonOperandName<Lv>> extends infer V
						? [V] extends [DbtyperErrorShape]
							? NameErrorAt<V, At, 1>
							: PgJsonKeyResult<Op, Lv, V>
						: never
				: Fallback
		: Fallback
	: Fallback

/** `V`: the property's type, with `null` where it may be absent. `->` is json again, `->>` its text. */
type PgJsonKeyResult<Op extends string, Lv extends SqlTypeShape, V> = [
	Lv["nullable"] | (null extends V ? true : false),
] extends [infer N extends boolean]
	? Exclude<V, null> extends infer P
		? Op extends "->"
			? JsonOf<Lv["type"], [P] extends [never] ? null : P, JsonOperandName<Lv>, N>
			: [P] extends [string]
				? [string] extends [P]
					? { type: "text"; arg: null; nullable: N }
					: { type: "text"; arg: { literals: P }; nullable: N } // a string-literal union stays a union
				: { type: "text"; arg: null; nullable: N }
		: never
	: never

/**
 * JSON-14: `->` / `->>` on JSON text of a known type `T` (a declared SQLite column, JSON-9, or a value read from one)
 * with a literal key: a label (`'k'`), a one-step path (`'$.k'`, `'$[0]'`) or an integer; anything else is `Fallback`
 * (the operator's catalog row, SQLT-36). `->` → JSON text of the property's type, `->>` → its SQL value.
 */
export type JsonTextKey<Op extends string, Lv extends SqlTypeShape, R, Fallback, At = null> = Op extends "->" | "->>"
	? Lv["arg"] extends { json: infer T }
		? [unknown] extends [T]
			? Fallback
			: JsonTextPathKey<JsonLiteralKey<R>> extends infer K extends string | number
				? [K] extends [never]
					? Fallback
					: JsonKeyType<T, K, JsonOperandName<Lv>> extends infer V
						? [V] extends [DbtyperErrorShape]
							? NameErrorAt<V, At, 1>
							: JsonTextKeyResult<Op, Lv, V>
						: never
				: Fallback
		: Fallback
	: Fallback

/** The key a SQLite path of one step names: `'$.k'` → `k`, `'$[2]'` → `2`, a label as it is; a longer path `never`. */
type JsonTextPathKey<K> = K extends `$.${infer P}`
	? P extends `${string}${"." | "[" | '"'}${string}`
		? never
		: P
	: K extends `$[${infer I extends number}]`
		? I
		: K extends `$${string}`
			? never
			: K

/**
 * `V`: the property's type, with `null` where it may be absent. `->` is JSON text again; `->>` the SQL value SQLite
 * returns: a string as its string type (a literal union stays one), a number INTEGER or REAL, a boolean 1/0, an
 * object or array its JSON text (`text`), a mix of these any storage class but a blob.
 */
type JsonTextKeyResult<Op extends string, Lv extends SqlTypeShape, V> = [
	Lv["nullable"] | (null extends V ? true : false),
] extends [infer N extends boolean]
	? Exclude<V, null> extends infer P
		? Op extends "->"
			? JsonOf<"text", [P] extends [never] ? null : P, JsonOperandName<Lv>, N>
			: [P] extends [never]
				? { type: "text"; arg: null; nullable: true }
				: [P] extends [string]
					? [string] extends [P]
						? { type: "text"; arg: null; nullable: N }
						: { type: "text"; arg: { literals: P }; nullable: N }
					: [P] extends [number]
						? { type: "json_number"; arg: null; nullable: N }
						: [P] extends [boolean]
							? { type: "boolean"; arg: null; nullable: N }
							: [P] extends [object]
								? { type: "text"; arg: null; nullable: N }
								: { type: "json_value"; arg: null; nullable: N }
		: never
	: never
