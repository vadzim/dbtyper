import type { SqlTypeShape } from "./sql-type-shape.ts"

/**
 * JSON-8: where values are combined (CASE, COALESCE, UNION [ALL] and the other set operations) the JSON types of
 * `json` / `jsonb` values combine as a union of their shapes. A shape without a structural type (`arg: null`, JsonValue,
 * PGT-11) makes the result JsonValue. These are the pure rules; the places that combine call them only for json types,
 * so no other query pays for them (JSON-16).
 */

/**
 * `X | Y`, except that the empty array (`readonly []`: the literal `'[]'`, `json_build_array()`) vanishes into any
 * other array type, so that `coalesce(json_agg(x), '[]')` is the array of `x` and nothing more (JSON-5).
 */
type JsonUnion<X, Y> = [X] extends [never]
	? Y
	: [Y] extends [readonly []]
		? [X] extends [readonly unknown[]]
			? X
			: X | Y
		: [X] extends [readonly []]
			? [Y] extends [readonly unknown[]]
				? Y
				: X | Y
			: X | Y

/** The `arg` of the combination of two json shapes: `{ json: X | Y }`, or `null` (JsonValue) when either has no shape. */
export type JsonArgUnion<A extends SqlTypeShape, B extends SqlTypeShape> = A["arg"] extends { json: infer X }
	? B["arg"] extends { json: infer Y }
		? { json: JsonUnion<X, Y> }
		: null
	: null

/** `W`, the common type of `A` and `B` (CASE branches, set-operation columns), with the union of their JSON shapes. */
export type MergeJsonArgs<W extends SqlTypeShape, A extends SqlTypeShape, B extends SqlTypeShape> = W["type"] extends
	"json" | "jsonb"
	? { type: W["type"]; arg: JsonArgUnion<A, B>; nullable: W["nullable"] }
	: W

/**
 * COALESCE: `F`, the first non-NULL argument's type, when it is json, with the union of the shapes of every json
 * argument. A string literal is a json value there ({@link JsonLiteralArgs}); another argument is left out.
 */
export type CoalesceJsonArgs<F extends SqlTypeShape, Args extends readonly SqlTypeShape[]> = F["type"] extends
	"json" | "jsonb"
	? { type: F["type"]; arg: JsonArgsUnion<Args>; nullable: F["nullable"] }
	: F

type JsonArgsUnion<Args extends readonly SqlTypeShape[], Acc = never> = Args extends readonly [
	infer H extends SqlTypeShape,
	...infer T extends readonly SqlTypeShape[],
]
	? H["type"] extends "json" | "jsonb"
		? H["arg"] extends { json: infer X }
			? JsonArgsUnion<T, JsonUnion<Acc, X>>
			: null
		: JsonArgsUnion<T, Acc>
	: [Acc] extends [never]
		? null
		: { json: Acc }

/**
 * JSON-5, JSON-8: the arguments of a COALESCE that gives json, with each string literal (`Asts`, by position) read as
 * the json value it is: `'[]'` the empty array (it vanishes into an array, `coalesce(json_agg(x), '[]')`), any other
 * text of unknown shape (`JsonValue`, `arg: null`).
 */
export type JsonLiteralArgs<Shapes extends readonly SqlTypeShape[], Asts extends readonly unknown[]> = {
	[I in keyof Shapes]: I extends keyof Asts
		? Asts[I] extends { kind: "string"; value: infer V }
			? { type: "json"; arg: V extends "[]" ? { json: readonly [] } : null; nullable: false }
			: Shapes[I]
		: Shapes[I]
}
