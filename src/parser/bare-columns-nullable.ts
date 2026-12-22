import type { JsqlDatabaseShape } from "../core/jsql-shapes.ts"
import type { AstCall, ExpressionParamsShape } from "./parse-expression-ast.ts"
import type { ScopeMap } from "./parser-scope.ts"
import type { RawSelectItem } from "./parse-select.ts"
import type { ResolveSelectList, ResolveSelectListFrom } from "./parse-select-resolve.ts"
import type { AstContainsAggregateCall, KnownAggregateName } from "./parse-select-grouped-aggregate.ts"
import type { AstLeafKeys } from "./ast-children.ts"
import type { NarrowPair, NarrowScope, WithReturningOf } from "./narrow-not-null.ts"
import type { NullableScopeEntry } from "./parse-select-join-using.ts"

/**
 * SQLT-66, CORE-30 (#412): an aggregate query without GROUP BY on SQLite returns one row even for an empty table, and
 * there every column of a FROM item read outside an aggregate call is NULL (checked on node:sqlite and
 * better-sqlite3: `select i + r, coalesce(nr, 0) + 1, i + count(*), count(*) from t` over an empty `t` gives
 * `null, 1, null, 0`). One rule for every item; CORE-2 then decides the item's nullability:
 * - an item without an aggregate call is resolved again over the FROM items made nullable (as the optional side of an
 *   outer join, SEL-18), so `*`, `t.*` and a correlated subquery's references follow too; a literal stays non-null;
 * - an item with an aggregate call (`i + count(*)`, `coalesce(max(i), i)`) is resolved again with each such column
 *   outside its aggregate calls read as `nullif(c, c)` (the column's type, nullable; the #410 device), while the
 *   aggregate calls keep the rows' scope (the WHERE's narrowing too, CORE-24), so `count(*)` stays non-null and
 *   `json_group_array(i)` keeps non-null elements.
 * Their columns replace those of the first pass `Res`; names and order are the first pass's (an item's output key is
 * kept on the item, SQLT-67). PostgreSQL rejects a bare column there (`groupByRule`), so only SQLite gets here.
 */
export type BareColumnsNullable<
	Res,
	Items extends readonly RawSelectItem[],
	Db extends JsqlDatabaseShape,
	From extends ScopeMap,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape,
	Pairs extends NarrowPair,
> =
	SplitItems<Db, Items, From> extends [
		infer Bare extends readonly RawSelectItem[],
		infer Mixed extends readonly RawSelectItem[],
	]
		? [Bare, Mixed] extends [readonly [], readonly []]
			? Res
			: [
						Bare extends readonly []
							? {}
							: ResolveSelectListFrom<
									Bare,
									Db,
									NullableFrom<From, From>,
									NullableFrom<Scope, From>,
									Params
								>,
						Mixed extends readonly []
							? {}
							: ResolveSelectList<Mixed, Db, NarrowScope<Scope, Pairs>, Params, NarrowScope<From, Pairs>>,
				  ] extends [infer B, infer M]
				? Res extends { returning: infer Ret }
					? WithReturningOf<Res, { returning: Replaced<Ret, ReturningOf<B>, ReturningOf<M>> }>
					: Res
				: Res
		: Res

type ReturningOf<R> = R extends { returning: infer Ret } ? Ret : {}

/** The first pass's columns `Ret`, each replaced by its column of `B` or `M` when one of them has it. */
type Replaced<Ret, B, M> = { [K in keyof Ret]: K extends keyof B ? B[K] : K extends keyof M ? M[K] : Ret[K] }

/**
 * The items without an aggregate call (`Bare`) and the items with one whose tree reads a column outside its aggregate
 * calls, rewritten by {@link NullBareColumns} (`Mixed`); an item with neither is the first pass's. Walked by index
 * (#179).
 */
type SplitItems<
	Db,
	Items extends readonly RawSelectItem[],
	From extends ScopeMap,
	Before extends readonly 1[] = [],
	Bare extends readonly RawSelectItem[] = [],
	Mixed extends readonly unknown[] = [],
> = Before["length"] extends Items["length"]
	? [Bare, Mixed]
	: Items[Before["length"]] extends infer H extends RawSelectItem
		? H extends { kind: "expr"; ast: infer A }
			? AstContainsAggregateCall<Db, A> extends true
				? NullBareColumns<Db, A, From> extends infer R
					? [A] extends [R]
						? SplitItems<Db, Items, From, [...Before, 1], Bare, Mixed> // reads no column outside its aggregates
						: SplitItems<Db, Items, From, [...Before, 1], Bare, [...Mixed, WithAst<H, R>]>
					: never
				: SplitItems<Db, Items, From, [...Before, 1], [...Bare, H], Mixed>
			: SplitItems<Db, Items, From, [...Before, 1], [...Bare, H], Mixed>
		: never

/**
 * `T` with every column of a FROM item of `From` read outside an aggregate call written `nullif(c, c)`. An aggregate
 * call (FILTER, ORDER BY and all) is kept whole; a window call is entered (it runs over the one result row); a
 * subquery is another query level and is never entered (`AstLeafKeys`, `kind: "select"`).
 */
type NullBareColumns<Db, T, From extends ScopeMap> = T extends { kind: "select" }
	? T
	: T extends { kind: "col"; parts: infer P }
		? IsFromColumn<P, From> extends true
			? AstCall<"nullif", readonly [T, T]>
			: T
		: T extends { kind: "function_call"; name: infer N extends string; args: infer A extends readonly unknown[] }
			? KnownAggregateName<Db, N, A> extends true
				? T
				: NullBareChildren<Db, T, From>
			: T extends object
				? NullBareChildren<Db, T, From>
				: T

type NullBareChildren<Db, T, From extends ScopeMap> = {
	[K in keyof T]: K extends AstLeafKeys ? T[K] : NullBareColumns<Db, T[K], From>
}

/** Whether the parts (`c`, `a.c`, `s.a.c`) name a column of a FROM item of this level (an outer column is a value). */
type IsFromColumn<P, From extends ScopeMap> = P extends readonly [infer C extends string]
	? C extends ColumnsOf<From[keyof From]>
		? true
		: false
	: P extends readonly [infer A, string]
		? A extends keyof From
			? true
			: false
		: P extends readonly [string, infer A, string]
			? A extends keyof From
				? true
				: false
			: false

type ColumnsOf<E> = E extends { columns: infer Cols } ? keyof Cols : never

/** The entries of `S` that are FROM items of `From`, nullable; the outer scopes stay. */
type NullableFrom<S extends ScopeMap, From extends ScopeMap> = {
	[K in keyof S]: K extends keyof From ? NullableScopeEntry<S[K]> : S[K]
}

/** The expression item `H` with its tree `R` (the alias and the output key stay). */
type WithAst<H, R> = H extends { as: infer As extends string }
	? { kind: "expr"; ast: R; as: As }
	: H extends { key: infer Key extends string }
		? { kind: "expr"; ast: R; key: Key }
		: { kind: "expr"; ast: R }
