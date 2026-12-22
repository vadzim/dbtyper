import type { SqlTypeOf, SqlTypeShape } from "../core/sql-type-shape.ts"

/** The first type of `Order` (a dialect's `numericOrder`: widest first) that is in the union `U`; `never` for none. */
export type FirstInOrder<Order extends readonly string[], U extends string> = Order extends readonly [
	infer H extends string,
	...infer T extends readonly string[],
]
	? H extends U
		? H
		: FirstInOrder<T, U>
	: never

/**
 * CORE-21 (#405): the type a choice between two different numeric types `Wide` (the wider) and `Other` gives, from the
 * dialect's `numericChoices` fact (`Choices[Wide][Other]`); `Wide` when the fact has no entry. SQLite hands the chosen
 * value back unchanged, so INTEGER with REAL is "integer or real" (`number | bigint` in big-integer mode).
 */
export type NumericChoice<Choices, Wide extends string, Other extends string> = Wide extends keyof Choices
	? Other extends keyof Choices[Wide]
		? Choices[Wide][Other] & string
		: Wide
	: Wide

/**
 * EXPR-20 (CORE-21, CORE-8, FN-8, FN-16): the one common-type rule of two type names, shared by CASE, `ARRAY[…]`,
 * COALESCE ({@link WiderNumeric}), set operations (set-operation-types.ts, #412) and the catalog's `common` result
 * code. Equal types stay; two numeric types give the one that comes first in `Order` (the dialect's `numericOrder`,
 * widest first; DLCT-4, #316: PostgreSQL docs 10.5 "UNION, CASE, and Related Constructs"), turned by the dialect's
 * `numericChoices` ({@link NumericChoice}); other unlike types give their entry in `numericChoices` (SQLite NUMERIC
 * with TEXT is NUMERIC, #414), else `Unlike` (the caller's own rule; the first type by default).
 */
export type CommonTypeName<
	Order extends readonly string[],
	A extends string,
	B extends string,
	Unlike extends string = A,
	Choices = {},
> = [A] extends [B]
	? A
	: [A | B] extends [Order[number]]
		? FirstInOrder<Order, A | B> extends infer W extends string
			? NumericChoice<Choices, W, Exclude<A | B, W>>
			: never
		: [A] extends [keyof Choices]
			? [B] extends [keyof Choices[A]]
				? Choices[A][B] & string
				: Unlike
			: Unlike

/**
 * {@link CommonTypeName} over value shapes: the shape whose type is the common one, so the first shape's own details
 * (enum labels, array elements) stay unless a wider numeric type wins. Arrays of two arrays, element-wise; an array with
 * a non-array, the first.
 */
export type WiderNumeric<
	Order extends readonly string[],
	A extends SqlTypeShape,
	B extends SqlTypeShape,
	Choices = {},
> = A extends {
	type: "array"
	arg: infer AE extends SqlTypeShape
}
	? B extends { type: "array"; arg: infer BE extends SqlTypeShape }
		? { type: "array"; arg: WiderNumeric<Order, AE, BE, Choices>; nullable: A["nullable"] } // `array[array[qty], array[big]]`
		: A
	: CommonTypeName<Order, A["type"], B["type"], A["type"], Choices> extends infer W extends string
		? W extends A["type"]
			? A
			: W extends B["type"]
				? B
				: SqlTypeOf<W, null, A["nullable"]> // CORE-21: a choice type of neither input
		: never
