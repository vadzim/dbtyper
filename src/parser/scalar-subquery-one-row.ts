import type { JsqlSelectStatementResult } from "../core/jsql-shapes.ts"
import type { RawSelectItem } from "./parse-select.ts"
import type { RawSelectItemsHaveAggregateCall } from "./parse-select-grouped-aggregate.ts"

/**
 * CORE-31: a scalar subquery that is an aggregate query without GROUP BY, HAVING, LIMIT, OFFSET, FETCH or set operation
 * always returns exactly one row. The select parser leaves its items on the result (`one_row_items`, only when it has no
 * GROUP BY, HAVING or paging; a set operation builds a new result without it); this reads them for an aggregate call
 * (the same test as SEL-28's, `RawSelectItemsHaveAggregateCall`).
 */

/** Does the select `S` return exactly one row (CORE-31). */
export type ReturnsExactlyOneRow<S extends JsqlSelectStatementResult, Db> = [Db] extends [null]
	? false
	: S extends { one_row_items: infer Items extends readonly RawSelectItem[] }
		? RawSelectItemsHaveAggregateCall<Db, Items>
		: false

/**
 * CORE-31: a SELECT with no GROUP BY, HAVING or paging carries its items (`one_row_items`), so a scalar subquery can ask
 * whether it is an aggregate query that always returns one row (the aggregate test needs the dialect, which only the
 * expression resolver has).
 */
export type AddOneRowMark<
	Res,
	Items,
	Meta extends { has_having_clause: boolean; have_explicit_group_by: boolean },
	Paged,
> = Meta["has_having_clause"] extends true
	? Res
	: Meta["have_explicit_group_by"] extends true
		? Res
		: Paged extends true
			? Res
			: Res & { one_row_items: Items }
