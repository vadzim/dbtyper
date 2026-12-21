import type { JsqlSelectStatementResult } from "../core/jsql-shapes.ts"
import type { KnownAggregateName } from "./parse-select-grouped-aggregate.ts"

/**
 * CORE-31: a scalar subquery that is an aggregate query without GROUP BY, HAVING, LIMIT, OFFSET, FETCH or set operation
 * always returns exactly one row. The select parser leaves its items on the result (`one_row_items`, only when it has no
 * GROUP BY, HAVING or paging; a set operation builds a new result without it); this reads them for an aggregate call.
 */

/** The fields of a node that hold no sub-expression (a subquery is another query level). */
type LeafKeys = "kind" | "parts" | "name" | "raw" | "value" | "op" | "written" | "type_parts" | "sel" | "sub"

/**
 * Does the expression hold a call of an aggregate function (a window function, `kind: "window_function"`, is not one,
 * but its arguments may hold one). An aggregate ORDER BY (FN-54), WITHIN GROUP (PGT-51) and FILTER stay part of the call.
 */
type HasAggregateCall<Db, T> = true extends AggregateCallIn<Db, T> ? true : false

type AggregateCallIn<Db, T> = T extends readonly unknown[]
	? AggregateCallIn<Db, T[number]>
	: T extends { kind: "function_call"; name: infer N extends string; args: infer A extends readonly unknown[] }
		? KnownAggregateName<Db, N, A> extends true
			? true
			: AggregateCallIn<Db, A[number]>
		: T extends object
			? AggregateCallIn<Db, T[Exclude<keyof T, LeafKeys>]>
			: false

type ItemsHaveAggregateCall<Db, Items> = true extends (
	Items extends readonly unknown[] ? ItemAggregate<Db, Items[number]> : false
)
	? true
	: false

type ItemAggregate<Db, H> = H extends { kind: "expr"; ast: infer Ast } ? HasAggregateCall<Db, Ast> : false

/** Does the select `S` return exactly one row (CORE-31). */
export type ReturnsExactlyOneRow<S extends JsqlSelectStatementResult, Db> = [Db] extends [null]
	? false
	: S extends { one_row_items: infer Items }
		? ItemsHaveAggregateCall<Db, Items>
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
