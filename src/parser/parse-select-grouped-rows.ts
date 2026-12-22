import type { JsqlDatabaseShape } from "../core/jsql-shapes.ts"
import type { AstCall, ExpressionParamsShape, ScalarExprAst } from "./parse-expression-ast.ts"
import type { ScopeMap } from "./parser-scope.ts"
import type { RawSelectItem } from "./parse-select.ts"
import type { OutNameFromExprAst, ResolveSelectList, ResolveSelectListFrom } from "./parse-select-resolve.ts"
import type {
	AstContainsAggregateCall,
	KnownAggregateName,
	RawSelectItemsHaveAggregateCall,
} from "./parse-select-grouped-aggregate.ts"
import type { AstLeafKeys, WithoutPlaces } from "./ast-children.ts"
import type {
	HavingKeyTargets,
	NarrowPair,
	NarrowScope,
	NarrowSelectByPairs,
	WithReturningOf,
} from "./narrow-not-null.ts"
import type { AstEqualsGroupKey, GroupKeysWithPositionsResolved } from "./parse-select-grouped.ts"
import type { Nullable } from "../core/sql-type-shape.ts"
import type { DialectFact } from "../core/dialect.ts"
import type { NullableScopeEntry } from "./parse-select-join-using.ts"

/**
 * CORE-30: the select list of a SELECT after its GROUP BY and HAVING. With a qualifying GROUP BY (at least one key;
 * a GROUP BY with a grouping-set form is {@link GroupingSetsSelectResult}, so every key list here qualifies) every
 * group holds at least one input row, so a value aggregate can be non-null: the list is resolved again with its
 * aggregate calls marked ({@link MarkGroupedCalls}, read by `ResolveFunctionCall`) over the scope the HAVING narrowed
 * (CORE-24). That second pass
 * runs only when it can change something: an item calls an aggregate and a column of the first pass is nullable, or a
 * column has a structural JSON type (an aggregate inside a JSON-building call, JSON-5).
 * Otherwise this is {@link NarrowSelectByPairs}.
 */
export type GroupedSelectResult<
	Res,
	Items extends readonly RawSelectItem[],
	Db extends JsqlDatabaseShape,
	From extends ScopeMap,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape,
	Pairs extends NarrowPair,
	Keys extends readonly ScalarExprAst[],
> = Keys extends readonly []
	? DialectFact<Db, "groupByRule"> extends false
		? RawSelectItemsHaveAggregateCall<Db, Items> extends true
			? BareColumnsNullable<
					NarrowSelectByPairs<Res, Items, Db, From, Scope, Params, Pairs>,
					Items,
					Db,
					From,
					Scope,
					Params
				>
			: NarrowSelectByPairs<Res, Items, Db, From, Scope, Params, Pairs>
		: NarrowSelectByPairs<Res, Items, Db, From, Scope, Params, Pairs>
	: (
				HasNullableColumn<Res> extends true
					? RawSelectItemsHaveAggregateCall<Db, Items> extends true
						? true
						: HasJsonShapedColumn<Res>
					: HasJsonShapedColumn<Res>
		  ) extends true
		? MarkGroupedItems<Db, Items> extends infer Marked extends readonly RawSelectItem[]
			? WithReturningOf<Res, GroupedPass<Marked, Db, NarrowScope<From, Pairs>, NarrowScope<Scope, Pairs>, Params>>
			: never
		: NarrowSelectByPairs<Res, Items, Db, From, Scope, Params, Pairs>

/**
 * The second pass reads only the `returning` of the list (the names, the order and the checks are the first pass's),
 * so it resolves the items alone (#395: the whole `ResolveSelectListFrom` computed the names again for the marked
 * items). A lone `*` (no aggregate, nothing marked) keeps the star reader.
 */
type GroupedPass<
	Items extends readonly RawSelectItem[],
	Db extends JsqlDatabaseShape,
	From extends ScopeMap,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape,
> = Items extends readonly [{ kind: "star" }]
	? ResolveSelectListFrom<Items, Db, From, Scope, Params>
	: ResolveSelectList<Items, Db, Scope, Params, From>

/** Whether a column of the result is nullable. */
type HasNullableColumn<Res> = Res extends { returning: infer Ret }
	? true extends NullableFlags<Ret[keyof Ret]>
		? true
		: false
	: false

type NullableFlags<C> = C extends { nullable: infer N } ? N : never

/**
 * JSON-5, CORE-30: whether a column has a structural JSON type. Such a column is non-null itself, so
 * {@link HasNullableColumn} misses it, but a field inside it can be an aggregate's nullable value
 * (`json_build_object('ids', json_agg(x))`), so the grouped pass runs for it; only JSON queries pay.
 */
type HasJsonShapedColumn<Res> = Res extends { returning: infer Ret }
	? true extends JsonShapedFlags<Ret[keyof Ret]>
		? true
		: false
	: false

type JsonShapedFlags<C> = C extends { arg: { json: unknown } } ? true : false

/**
 * SQLT-66: an aggregate query without GROUP BY on SQLite returns one row even for an empty table, and there its bare
 * columns are NULL. The items without an aggregate call are resolved again over the FROM items made nullable (as the
 * optional side of an outer join, SEL-18), and their columns replace those of the first pass; the aggregates keep
 * theirs (`count(*)` stays non-null). A literal item stays non-null, since it reads no column.
 */
type BareColumnsNullable<
	Res,
	Items extends readonly RawSelectItem[],
	Db extends JsqlDatabaseShape,
	From extends ScopeMap,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape,
> =
	ItemsWithoutAggregate<Db, Items> extends infer Bare extends readonly RawSelectItem[]
		? Bare extends readonly []
			? Res
			: Res extends { returning: infer Ret }
				? ResolveSelectListFrom<Bare, Db, NullableFrom<From, From>, NullableFrom<Scope, From>, Params> extends {
						returning: infer BareRet
					}
					? WithReturningOf<
							Res,
							{ returning: { [K in keyof Ret]: K extends keyof BareRet ? BareRet[K] : Ret[K] } }
						>
					: Res
				: Res
		: Res

/** The items of `Items` that call no aggregate (walked by index, #179). */
type ItemsWithoutAggregate<
	Db,
	Items extends readonly RawSelectItem[],
	Before extends readonly 1[] = [],
	Acc extends readonly RawSelectItem[] = [],
> = Before["length"] extends Items["length"]
	? Acc
	: ItemsWithoutAggregate<
			Db,
			Items,
			[...Before, 1],
			RawSelectItemsHaveAggregateCall<Db, [Items[Before["length"]]]> extends true
				? Acc
				: [...Acc, Items[Before["length"]]]
		>

/** The entries of `S` that are FROM items of `From`, nullable; the outer scopes stay. */
type NullableFrom<S extends ScopeMap, From extends ScopeMap> = {
	[K in keyof S]: K extends keyof From ? NullableScopeEntry<S[K]> : S[K]
}

/** CORE-30: the mark of an aggregate call that the grouped pass resolves as grouped (`ResolveFunctionCall`). */
export interface GroupedCallMark {
	grouped: true
}

/**
 * CORE-30 (#395): `T` (the select items, or a node in them) with every aggregate call without FILTER marked
 * {@link GroupedCallMark}, down through the generic walk's children (`coalesce(max(a), 0)`, `sum(count(*)) over ()`);
 * a subtree with no aggregate call is `T` itself, so the second pass resolves it from the first pass's cache. A
 * subquery is another query level and is never entered (`AstLeafKeys`, `kind: "select"`).
 */
type MarkGroupedCalls<Db, T> = T extends { kind: "select" }
	? T
	: T extends object
		? AstContainsAggregateCall<Db, T> extends true
			? T extends {
					kind: "function_call"
					name: infer N extends string
					args: infer A extends readonly unknown[]
				}
				? KnownAggregateName<Db, N, A> extends true
					? T extends { filter: ScalarExprAst }
						? T // a filtered aggregate stays nullable
						: T & GroupedCallMark
					: MarkChildren<Db, T>
				: MarkChildren<Db, T>
			: T
		: T

/** The items with their aggregate calls marked ({@link MarkGroupedCalls}); an item without one stays itself. */
type MarkGroupedItems<Db, Items extends readonly RawSelectItem[]> = {
	[I in keyof Items]: Items[I] extends { kind: "expr"; ast: infer A }
		? AstContainsAggregateCall<Db, A> extends true
			? { [K in keyof Items[I]]: K extends "ast" ? MarkGroupedCalls<Db, A> : Items[I][K] }
			: Items[I]
		: Items[I]
}

type MarkChildren<Db, T> = { [K in keyof T]: K extends AstLeafKeys ? T[K] : MarkGroupedCalls<Db, T[K]> }

/**
 * SEL-50, CORE-30 (#407): the select list after a GROUP BY with a grouping-set form (`grouping_sets` of its meta).
 * The list is resolved again over the FROM items whose key columns missing from some set are nullable (the rows of
 * that set hold NULL there), then narrowed by the HAVING (CORE-24: `having region is not null` drops those rows); an
 * item equal to such a key that is no column (`lower(city)`, an output position) is made nullable by its name. The
 * aggregates are resolved as grouped only when no set is empty (`qualifying`): the empty set's one group exists even
 * without input rows. Such a key inside a larger item (`upper(lower(city))` for the key `lower(city)`, #410) is
 * resolved as nullable too ({@link NullableKeyInsides}).
 */
export type GroupingSetsSelectResult<
	Res,
	Items extends readonly RawSelectItem[],
	Db extends JsqlDatabaseShape,
	From extends ScopeMap,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape,
	HavingTargets,
	Keys extends readonly ScalarExprAst[],
	Sets extends { readonly nullable: readonly ScalarExprAst[]; readonly qualifying: boolean },
	NK extends readonly ScalarExprAst[] = GroupKeysWithPositionsResolved<Sets["nullable"], Items>,
> = [
	WidenKeyColumns<From, NK>,
	WidenKeyColumns<Scope, NK>,
	NullableKeyInsides<Items, ExpressionKeys<NK[number]>>,
] extends [infer WF extends ScopeMap, infer WS extends ScopeMap, infer NItems extends readonly RawSelectItem[]]
	? HavingKeyTargets<WS, HavingTargets, Keys> extends infer Pairs extends NarrowPair
		? NullableKeyItems<
				WithReturningOf<
					Res,
					Sets["qualifying"] extends true
						? GroupedPass<
								MarkGroupedItems<Db, NItems>,
								Db,
								NarrowScope<WF, Pairs>,
								NarrowScope<WS, Pairs>,
								Params
							>
						: ResolveSelectListFrom<NItems, Db, NarrowScope<WF, Pairs>, NarrowScope<WS, Pairs>, Params>
				>,
				Items,
				ExpressionKeys<NK[number]>,
				Scope,
				Db
			>
		: never
	: never

type KeyColumnRefs<K> = K extends { kind: "col"; parts: infer P } ? P : never

/** The column of FROM item `A` that a key's parts name (`c`, `a.c`, `s.a.c`). */
type KeyColumnOf<A, P> = P extends readonly [infer C extends string]
	? C
	: P extends readonly [A, infer C extends string]
		? C
		: P extends readonly [string, A, infer C extends string]
			? C
			: never

/** `S` with the columns the keys `NK` name nullable in the FROM items of this level (not a CTE, not an outer scope). */
type WidenKeyColumns<S extends ScopeMap, NK extends readonly ScalarExprAst[]> = [KeyColumnRefs<NK[number]>] extends [
	never,
]
	? S
	: {
				[A in keyof S]: S[A] extends { schema: "__cte__" } | { outerDepth: unknown }
					? S[A]
					: WidenEntry<S[A], KeyColumnOf<A, KeyColumnRefs<NK[number]>>>
		  } extends infer W extends ScopeMap
		? W
		: S

/** The entry with its columns `C` nullable, the merged USING columns too (CORE-9). */
type WidenEntry<E, C> = [C] extends [never]
	? E
	: { [F in keyof E]: F extends "columns" | "using" ? WidenColumns<E[F], C> : E[F] }

type WidenColumns<Cols, C> = { [K in keyof Cols]: K extends C ? Nullable<Cols[K] & SqlTypeShapeLike> : Cols[K] }

type SqlTypeShapeLike = { type: string; arg: unknown; nullable: boolean }

type ExpressionKeys<K> = K extends { kind: "col" } ? never : K extends ScalarExprAst ? K : never

/**
 * #410: the items with every subexpression below the item's own root that equals one of the expression keys `NK`
 * written as `nullif(k, k)`: the key's type, nullable, as the rows of a set without the key hold NULL there. A key has
 * an equality operator (PostgreSQL groups by it), so the call always resolves. The root keeps its tree, so the output
 * name stays (a whole item equal to a key is {@link NullableKeyItems}). No expression key: the items themselves.
 */
type NullableKeyInsides<Items extends readonly RawSelectItem[], NK> = [NK] extends [never]
	? Items
	: {
			[I in keyof Items]: Items[I] extends { kind: "expr"; ast: infer A extends object }
				? { [K in keyof Items[I]]: K extends "ast" ? KeyChildrenNullable<A, WithoutPlaces<NK>> : Items[I][K] }
				: Items[I]
		}

type KeyChildrenNullable<T, NK> = {
	[K in keyof T]: K extends AstLeafKeys ? T[K] : KeyNodeNullable<T[K], NK>
}

type KeyNodeNullable<T, NK> = T extends { kind: "select" }
	? T // another query level
	: T extends object
		? [T] extends [NK]
			? AstCall<"nullif", readonly [T, T]>
			: KeyChildrenNullable<T, NK>
		: T

/** The result with the items equal to one of the keys `NK` nullable (by their output name). */
type NullableKeyItems<Res, Items extends readonly RawSelectItem[], NK, Scope extends ScopeMap, Db> = [NK] extends [
	never,
]
	? Res
	: Res extends { returning: infer Ret }
		? KeyItemNames<Items, NK & ScalarExprAst, Scope, Db> extends infer Names
			? WithReturningOf<
					Res,
					{ returning: { [K in keyof Ret]: K extends Names ? Nullable<Ret[K] & SqlTypeShapeLike> : Ret[K] } }
				>
			: Res
		: Res

type KeyItemNames<Items extends readonly RawSelectItem[], NK extends ScalarExprAst, Scope extends ScopeMap, Db> = {
	[I in keyof Items]: Items[I] extends { kind: "expr"; ast: infer A extends ScalarExprAst }
		? AstEqualsGroupKey<A, [NK]> extends true
			? OutNameFromExprAst<
					A,
					Items[I] extends { as: infer As extends string } ? As : undefined,
					Items["length"] extends 1 ? true : false,
					Scope,
					never,
					Db
				>
			: never
		: never
}[number]
