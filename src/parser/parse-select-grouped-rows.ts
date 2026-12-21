import type { JsqlDatabaseShape } from "../core/jsql-shapes.ts"
import type { ExpressionParamsShape, ScalarExprAst } from "./parse-expression-ast.ts"
import type { ScopeMap } from "./parser-scope.ts"
import type { RawSelectItem } from "./parse-select.ts"
import type { ResolveSelectListFrom } from "./parse-select-resolve.ts"
import type { RawSelectItemsHaveAggregateCall } from "./parse-select-grouped-aggregate.ts"
import type { NarrowPair, NarrowScope, NarrowSelectByPairs, WithReturningOf } from "./narrow-not-null.ts"
import type { DialectFact } from "../core/dialect.ts"
import type { NullableScopeEntry } from "./parse-select-join-using.ts"

/**
 * CORE-30: the select list of a SELECT after its GROUP BY and HAVING. With a qualifying GROUP BY (at least one key;
 * GROUPING SETS, ROLLUP, CUBE and `()` are not accepted by the parser, so every accepted key list qualifies) every
 * group holds at least one input row, so a value aggregate can be non-null: the list is resolved again with
 * `groupedRows` on `Db` (read by `ResolveFunctionCall`) over the scope the HAVING narrowed (CORE-24). That second pass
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
		? WithReturningOf<
				Res,
				ResolveSelectListFrom<
					Items,
					Db & { groupedRows: true },
					NarrowScope<From, Pairs>,
					NarrowScope<Scope, Pairs>,
					Params
				>
			>
		: NarrowSelectByPairs<Res, Items, Db, From, Scope, Params, Pairs>

/** Whether a column of the result is nullable. */
type HasNullableColumn<Res> = Res extends { returning: infer Ret }
	? true extends NullableFlags<Ret[keyof Ret]>
		? true
		: false
	: false

type NullableFlags<C> = C extends { nullable: infer N } ? N : never

/**
 * JSON-5, CORE-30: whether a column has a structural JSON type. Such a column is non-null itself, but it can hold an
 * aggregate (`json_build_object('ids', json_agg(x))`) that {@link RawSelectItemsHaveAggregateCall} does not see (it
 * does not search the arguments of a non-aggregate call), so the grouped pass runs for it; only JSON queries pay.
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
