import type { SqlTypeShape } from "../core/sql-type-shape.ts"
import type { FirstInOrder } from "./function-catalog-result.ts"

/**
 * #316: of two value shapes the one PostgreSQL's UNION / CASE resolution (docs 10.5 "UNION, CASE, and Related
 * Constructs") converts both to, when both are numeric: the one that comes first in `Order` (the dialect's
 * `numericOrder`, widest first; DLCT-4). `A` for equal types and when either type is outside `Order` (the caller's own
 * rule applies there). CASE and `ARRAY[…]` use it; arithmetic and the `common` catalog code read the same order.
 */
export type WiderNumeric<
	Order extends readonly string[],
	A extends SqlTypeShape,
	B extends SqlTypeShape,
> = A["type"] extends B["type"]
	? A
	: [A["type"] | B["type"]] extends [Order[number]]
		? FirstInOrder<Order, A["type"] | B["type"]> extends A["type"]
			? A
			: B
		: A
