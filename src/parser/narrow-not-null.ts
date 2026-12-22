import type { JsqlDatabaseShape } from "../core/jsql-shapes.ts"
import type { DbtyperErrorShape } from "../dbtyper-error.ts"
import type { ExpressionParamsShape, ScalarExprAst, ScalarIdentParts } from "./parse-expression-ast.ts"
import type { ScopeMap, UsingColumnsOf } from "./parser-scope.ts"
import type { NearestScopeKeysWithColumn } from "./scope-unqualified-helpers.ts"
import type { RawSelectItem } from "./parse-select.ts"
import type { ResolveSelectListFrom } from "./parse-select-resolve.ts"

/**
 * CORE-24, CORE-25, CORE-27, CORE-32: the plain column references a condition proves non-null. Only the `AND` spine
 * is walked (parentheses leave no node), so `OR`, `CASE`, calls and other operators narrow nothing; each conjunct is a
 * null-rejecting predicate ({@link RejectTargets}) or `NOT` around one ({@link NotTargets}). `never` when none: the cheap
 * test every caller makes before any narrowing work.
 */
export type NarrowTargets<A> = A extends { kind: "and"; left: infer L; right: infer R }
	? NarrowTargets<L> | NarrowTargets<R>
	: A extends { kind: "not"; inner: infer I }
		? NotTargets<I>
		: RejectTargets<A>

/** The parts of a plain column reference (`never` for anything else). */
type ColParts<E> = E extends { kind: "col"; parts: infer P extends ScalarIdentParts } ? P : never

/**
 * CORE-24, CORE-32: `c IS NOT NULL`; a comparison (each side); `LIKE` / `ILIKE` (either operand); `c IN (…)` with a list
 * or a subquery (`c` only); `c BETWEEN a AND b` (all three). `IS [NOT] DISTINCT FROM` (`is_cmp`) and `= ANY` are none.
 */
type RejectTargets<A> = A extends { kind: "is_not_null"; expr: infer E }
	? ColParts<E>
	: A extends { kind: "cmp"; left: infer L; right: infer R }
		? ColParts<L> | ColParts<R>
		: A extends { kind: "like"; expr: infer E; pattern: infer P }
			? ColParts<E> | ColParts<P>
			: A extends { kind: "in_list" | "in_subquery"; expr: infer E }
				? ColParts<E>
				: A extends { kind: "between"; expr: infer E; low: infer Lo; high: infer Hi }
					? ColParts<E> | ColParts<Lo> | ColParts<Hi>
					: never

/**
 * CORE-32: `NOT (…)` around a predicate narrows its columns too, `NOT (c IS NULL)` narrows `c`; but `NOT BETWEEN`
 * narrows only `c`, `NOT IN (subquery)` nothing (an empty subquery passes a NULL `c`), and `NOT (c IS NOT NULL)` or a
 * `NOT` around anything else nothing (CORE-27).
 */
type NotTargets<I> = I extends { kind: "is_null"; expr: infer E }
	? ColParts<E>
	: I extends { kind: "between"; expr: infer E }
		? ColParts<E>
		: I extends { kind: "in_subquery" | "is_not_null" }
			? never
			: RejectTargets<I>

/** The reads of a `ParseWhereExpression` outcome of a `narrow` clause row (the outcome itself otherwise). */
export type ReadsOf<W> = W extends { reads: infer R } ? R : W

/** The targets of a `ParseWhereExpression` outcome of a `narrow` clause row (`never` otherwise). */
export type TargetsOf<W> = W extends { targets: [infer T] } ? T : never

/** One narrowed column: the scope key of its FROM item and the column key (a tuple, not an object literal: #341). */
export type NarrowPair = [k: string, c: string]

/** A FROM item of this query level: not a CTE definition, not an entry of an enclosing query (CORE-27). */
type IsLevelItem<E> = E extends { schema: "__cte__" } ? false : E extends { outerDepth: unknown } ? false : true

/** CORE-24: the FROM item and column one plain reference names (`never` for an outer or CTE-only name). */
type TargetPair<Scope extends ScopeMap, P> = P extends readonly [infer C extends string]
	? NearestScopeKeysWithColumn<Scope, C> extends infer K
		? K extends keyof Scope & string
			? IsLevelItem<Scope[K]> extends true
				? C extends keyof UsingColumnsOf<Scope[K]>
					? [K, UsingTarget<C>] // CORE-9, #317: the merged column, not the item's own
					: NullablePair<Scope[K], K, C>
				: never
			: never
		: never
	: P extends readonly [infer T extends string, infer C extends string]
		? T extends keyof Scope
			? C extends keyof Scope[T]["columns"]
				? IsLevelItem<Scope[T]> extends true
					? NullablePair<Scope[T], T, C>
					: never
				: never
			: never
		: P extends readonly [infer S extends string, infer T extends string, infer C extends string]
			? T extends keyof Scope
				? Scope[T] extends { schema: S; table: T; columns: infer Cols }
					? C extends keyof Cols
						? IsLevelItem<Scope[T]> extends true
							? NullablePair<Scope[T], T, C>
							: never
						: never
					: never
				: never
			: never

/** `[K, C]`, or `never` when the column is already non-null: most tests are on NOT NULL keys and need no second resolve. */
type NullablePair<E, K extends string, C extends string> = E extends { columns: { [P in C]: { nullable: false } } }
	? never
	: [K, C]

/** The FROM items and columns the targets (a union of {@link NarrowTargets}) name in `Scope`. */
export type NarrowPairs<Scope extends ScopeMap, Targets> = Targets extends unknown ? TargetPair<Scope, Targets> : never

type NonNullColumn<Col> = { [P in keyof Col]: P extends "nullable" ? false : Col[P] }

export type NarrowColumns<Cols, C> = { [K in keyof Cols]: K extends C ? NonNullColumn<Cols[K]> : Cols[K] }

/** A narrowing target that names the merged USING column `C` of an item (its `using`, #317). */
type UsingTarget<C extends string> = `using ${C}`

type NarrowEntry<E, C> = {
	[P in keyof E]: P extends "columns"
		? NarrowColumns<E[P], C>
		: P extends "using"
			? NarrowColumns<E[P], C extends UsingTarget<infer U> ? U : never>
			: E[P]
}

/** `Scope` with the columns of `Pairs` non-null; every other entry and field is kept as it is. */
export type NarrowScope<Scope extends ScopeMap, Pairs extends NarrowPair> = [Pairs] extends [never]
	? Scope
	: {
				[K in keyof Scope]: K extends Pairs[0]
					? NarrowEntry<Scope[K], Extract<Pairs, [K, string]>[1]>
					: Scope[K]
		  } extends infer S extends ScopeMap
		? S
		: Scope

/** CORE-24, CORE-25, CORE-29: `Scope` narrowed by the targets of a top-level condition (unchanged when none). */
export type NarrowScopeBy<Scope extends ScopeMap, Targets> = [Targets] extends [never]
	? Scope
	: NarrowScope<Scope, NarrowPairs<Scope, Targets> & NarrowPair>

/** CORE-29: no column the UPDATE assigns in SET is narrowed (RETURNING shows the new value). */
export type NarrowScopeExceptSet<
	Scope extends ScopeMap,
	Targets,
	Schema extends string,
	Table extends string,
	SetCols extends string,
> = [Targets] extends [never]
	? Scope
	: NarrowScope<Scope, Exclude<NarrowPairs<Scope, Targets>, SetPairs<Scope, Schema, Table, SetCols>> & NarrowPair>

type SetPairs<Scope extends ScopeMap, Schema extends string, Table extends string, SetCols extends string> = {
	[K in keyof Scope & string]: Scope[K] extends { schema: Schema; table: Table } ? [K, SetCols] : never
}[keyof Scope & string]

/**
 * CORE-24: `[Res, From, Scope]` of a SELECT after its WHERE: with targets, the select list is resolved again over the
 * narrowed FROM items (only `returning` changes); without any, all three as they were (no work).
 */
export type NarrowSelect<
	Res,
	Items extends readonly RawSelectItem[],
	Db extends JsqlDatabaseShape,
	From extends ScopeMap,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape,
	Targets,
> = [Targets] extends [never]
	? [Res, From, Scope]
	: NarrowPairs<Scope, Targets> extends infer Pairs extends NarrowPair
		? [Pairs] extends [never]
			? [Res, From, Scope]
			: NarrowScope<From, Pairs> extends infer NFrom extends ScopeMap
				? NarrowScope<Scope, Pairs> extends infer NScope extends ScopeMap
					? [WithReturningOf<Res, ResolveSelectListFrom<Items, Db, NFrom, NScope, Params>>, NFrom, NScope]
					: never
				: never
		: never

/** `Res` with the `returning` of `Again` (kept as it is when `Again` is an error). */
export type WithReturningOf<Res, Again> = Again extends DbtyperErrorShape
	? Res
	: Again extends { returning: infer Ret }
		? { [P in keyof Res]: P extends "returning" ? Ret : Res[P] }
		: Res

/** CORE-24: the targets of a HAVING that are GROUP BY key columns (as one FROM item column, however spelled). */
export type HavingKeyTargets<Scope extends ScopeMap, Targets, Keys extends readonly ScalarExprAst[]> = [
	Targets,
] extends [never]
	? never
	: Extract<NarrowPairs<Scope, Targets>, NarrowPairs<Scope, KeyColumnParts<Keys[number]>>>

type KeyColumnParts<K> = K extends { kind: "col"; parts: infer P extends ScalarIdentParts } ? P : never

/** CORE-24: `Res` after a HAVING whose GROUP BY key pairs are `Pairs`: the select list resolved again (see {@link NarrowSelect}). */
export type NarrowSelectByPairs<
	Res,
	Items extends readonly RawSelectItem[],
	Db extends JsqlDatabaseShape,
	From extends ScopeMap,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape,
	Pairs extends NarrowPair,
> = [Pairs] extends [never]
	? Res
	: WithReturningOf<
			Res,
			ResolveSelectListFrom<Items, Db, NarrowScope<From, Pairs>, NarrowScope<Scope, Pairs>, Params>
		>
