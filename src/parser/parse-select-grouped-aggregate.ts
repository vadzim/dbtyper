import type { FunctionCatalogOf } from "./declared-functions.ts"
import type { AstChildren } from "./ast-children.ts"
import type { SelectGroupClauseMeta } from "./parse-select-group-by.ts"
import type { ScalarExprAst } from "./parse-expression-ast.ts"
import type { RawSelectItem } from "./parse-select.ts"
import type { IsAggregateCall } from "./function-catalog.ts"

/**
 * An aggregate call: the `"aggregate"` kind of the function's row in the catalog of the chain's dialect
 * (`functionCatalog` fact, src/parser/function-catalog.ts).
 */
export type KnownAggregateName<Db, N extends string, Args extends readonly unknown[]> = IsAggregateCall<
	FunctionCatalogOf<Db>,
	Lowercase<N>,
	Args["length"]
>

/**
 * Whether `Ast` calls an aggregate outside a subquery (SEL-28, CORE-30, CORE-31). Every node is searched through the
 * generic walk ({@link AstChildren}): the arguments of a non-aggregate call (`coalesce(max(x), 0)`), a window call's
 * arguments and OVER clause (`sum(count(*)) over ()`), `row(…)`, `= any (…)`. An aggregate ORDER BY (FN-54),
 * WITHIN GROUP (PGT-51) and FILTER stay part of the call.
 */
export type AstContainsAggregateCall<Db, Ast> = true extends AggregateCallIn<Db, Ast> ? true : false

/** A name or a literal: a node with no sub-expression, answered by one test (#371: the walk took six). */
type AstLeafNode = { kind: "col" | "number" | "string" | "param" | "positional-param" }

type AggregateCallIn<Db, T> = T extends AstLeafNode
	? false
	: T extends {
				kind: "function_call"
				name: infer N extends string
				args: infer A extends readonly unknown[]
		  }
		? KnownAggregateName<Db, N, A> extends true
			? true
			: AggregateCallIn<Db, AstChildren<T>>
		: T extends object
			? AggregateCallIn<Db, AstChildren<T>>
			: false

export type SelectItemsNeedGroupedProjRules<
	Db,
	Meta extends SelectGroupClauseMeta,
	Items extends readonly RawSelectItem[],
> = Meta["has_having_clause"] extends true
	? true
	: Meta["have_explicit_group_by"] extends true
		? true
		: RawSelectItemsHaveAggregateCall<Db, Items>

/** Walks the items by index and hands each to a helper (splitting the tuple per step is quadratic, #179 item 2). */
export type RawSelectItemsHaveAggregateCall<
	Db,
	Items extends readonly RawSelectItem[],
	Before extends readonly 1[] = [],
> = Before["length"] extends Items["length"]
	? false
	: RawSelectItemHasAggregateCall<Db, Items[Before["length"]]> extends true
		? true
		: RawSelectItemsHaveAggregateCall<Db, Items, [...Before, 1]>

type RawSelectItemHasAggregateCall<Db, H> = H extends { kind: "expr"; ast: infer Ast extends ScalarExprAst }
	? AstContainsAggregateCall<Db, Ast>
	: false

/**
 * #385, ERR-14: where the aggregate call in `Ast` is written (the `at` of its node, src/parser/expression-place.ts),
 * the place of an error about it; `never` when no aggregate call keeps one. Several calls give a union. Error path
 * only.
 */
export type AggregateCallAt<Db, T> = T extends {
	kind: "function_call"
	name: infer N extends string
	args: infer A extends readonly unknown[]
}
	? KnownAggregateName<Db, N, A> extends true
		? T extends { at: infer At extends string }
			? At
			: never
		: AggregateCallAt<Db, AstChildren<T>>
	: T extends object
		? AggregateCallAt<Db, AstChildren<T>>
		: never
