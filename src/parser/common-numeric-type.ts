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
 * #316: of two value shapes the one PostgreSQL's UNION / CASE resolution (docs 10.5 "UNION, CASE, and Related
 * Constructs") converts both to, when both are numeric: the one that comes first in `Order` (the dialect's
 * `numericOrder`, widest first; DLCT-4). `A` for equal types and when either type is outside `Order` (the caller's own
 * rule applies there); arrays of two numeric element types, element-wise. CASE and `ARRAY[…]` use it; arithmetic and the `common` catalog code read the same order.
 */
export type WiderNumeric<Order extends readonly string[], A extends SqlTypeShape, B extends SqlTypeShape> = A extends {
	type: "array"
	arg: infer AE extends SqlTypeShape
}
	? B extends { type: "array"; arg: infer BE extends SqlTypeShape }
		? { type: "array"; arg: WiderNumeric<Order, AE, BE>; nullable: A["nullable"] } // `array[array[qty], array[big]]`
		: A
	: A["type"] extends B["type"]
		? A
		: [A["type"] | B["type"]] extends [Order[number]]
			? FirstInOrder<Order, A["type"] | B["type"]> extends A["type"]
				? A
				: B
			: A
