import type { SqlTypeShape } from "../core/sql-type-shape.ts"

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
 * EXPR-20 (CORE-21, FN-8, FN-16): the one common-type rule of two type names, shared by CASE, `ARRAY[…]`, COALESCE
 * ({@link WiderNumeric}) and the catalog's `common` result code. Equal types stay; two numeric types give the one that
 * comes first in `Order` (the dialect's `numericOrder`, widest first; DLCT-4, #316: PostgreSQL docs 10.5 "UNION, CASE,
 * and Related Constructs"); other unlike types give `Unlike` (the caller's own rule; the first type by default).
 */
export type CommonTypeName<
	Order extends readonly string[],
	A extends string,
	B extends string,
	Unlike extends string = A,
> = [A] extends [B] ? A : [A | B] extends [Order[number]] ? FirstInOrder<Order, A | B> : Unlike

/**
 * {@link CommonTypeName} over value shapes: the shape whose type is the common one, so the first shape's own details
 * (enum labels, array elements) stay unless a wider numeric type wins. Arrays of two arrays, element-wise; an array with
 * a non-array, the first.
 */
export type WiderNumeric<Order extends readonly string[], A extends SqlTypeShape, B extends SqlTypeShape> = A extends {
	type: "array"
	arg: infer AE extends SqlTypeShape
}
	? B extends { type: "array"; arg: infer BE extends SqlTypeShape }
		? { type: "array"; arg: WiderNumeric<Order, AE, BE>; nullable: A["nullable"] } // `array[array[qty], array[big]]`
		: A
	: CommonTypeName<Order, A["type"], B["type"]> extends A["type"]
		? A
		: B
