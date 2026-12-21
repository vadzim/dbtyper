import type { SqlTypeOf, SqlTypeShape } from "../core/sql-type-shape.ts"
import type { Errors, FormatError } from "../dbtyper-error.ts"

// JSON-12: reading a property or an element out of a typed JSON value (`T` of `arg: { json: T }`). The key lookup and
// the 2309 error are dialect-neutral (SQLite's `->` / `->>`, JSON-14, reuse them); a dialect only wraps the result.

/** What a union member without the key contributes before it is told from "has no object with the key". */
declare const missing: unique symbol
type Missing = { readonly [missing]: true }

/** The value a string key reads from one member of `T`: NULL for a non-object, `Missing` for an object without it. */
type ReadStringKey<M, K extends string> = M extends readonly unknown[]
	? null // a string key on an array: SQL NULL
	: M extends object
		? string extends keyof M
			? K extends DeclaredKeys<M>
				? ReadProperty<M, K>
				: M[string & keyof M] | null // an index signature: the key may be absent (JSON-12)
			: K extends keyof M
				? ReadProperty<M, K>
				: Missing
		: null

/** A declared property: optional ones may be absent. */
type ReadProperty<M, K extends keyof M> = {} extends Pick<M, K> ? Exclude<M[K], undefined> | null : M[K]

/** The keys of `M` written as properties, without its index signature. */
type DeclaredKeys<M> = keyof { [P in keyof M as string extends P ? never : number extends P ? never : P]: 0 }

/** The value an integer key reads from one member of `T`: the element of an array (NULL beyond it), else NULL. */
type ReadIndex<M, K extends string> = M extends readonly unknown[]
	? number extends M["length"]
		? M[number] | null
		: K extends keyof M
			? M[K]
			: null
	: null

/** The Key's value type (with `null` where the key may be absent), or `Missing` when no member of `T` has the key. */
type Read<T, Key extends string | number> = Key extends string ? ReadStringKey<T, Key> : ReadIndex<T, `${Key}`>

/**
 * The type read by the literal key `Key` (a string, or an integer for arrays) out of the JSON type `T`, or the 2309
 * error naming `Where` (the declared column, "a JSON object" for a built value) when no object type of `T` has it.
 * `null` is in the result wherever the property may be absent or is `null` itself.
 */
export type JsonKeyType<T, Key extends string | number, Where extends string> =
	Read<T, Key> extends infer V
		? [Exclude<V, Missing>] extends [never]
			? FormatError<Errors["UNKNOWN_JSON_KEY"], [`${Key}`, Where]>
			: [V] extends [Exclude<V, Missing>]
				? V
				: Exclude<V, Missing> | null // one member of a union lacks the key
		: never

/** The literal key of the right operand of `->` / `->>`: its string, or an integer's digits as a number; else `never`. */
export type JsonLiteralKey<R> = R extends { kind: "string"; value: infer V extends string }
	? V
	: R extends { kind: "number"; raw: infer N extends `${bigint}` }
		? N extends `${infer I extends number}`
			? I
			: never
		: never

/** The name `Where` of an operand: its declared column, else "a JSON object". */
export type JsonOperandName<S extends SqlTypeShape> = S["arg"] extends { column: infer N extends string }
	? N
	: "a JSON object"

/** A `json` / `jsonb` shape of `T` that remembers the declared column it was read from (for 2309). */
export type JsonOf<Base extends string, T, Where extends string, N extends boolean> = SqlTypeOf<
	Base,
	Where extends "a JSON object" ? { json: T } : { json: T; column: Where },
	N
>
