import type { LastOf } from "./type-utils.ts"
import type { JsqlDatabaseShape } from "./jsql-shapes.ts"
import type { JsqlDbGetData } from "./jsql-utils.ts"

/**
 * SQLT-86, #419: what a SQLite CREATE VIEW collects about its select, besides `follow` (jsql-view-follow.ts), and
 * whether a view can be read (3914). The marks travel with the select's user types (parse-select-user-types.ts:
 * SQLite has no user types, so the channel that already visits every clause, subquery and CTE of a CREATE VIEW
 * carries them), each starting with {@link ViewUse}:
 * - `schema.table.column` / `>schema.table.column`: a table column the view names, directly or through a view's,
 *   CTE's or subquery's column (the view's `uses`, jsql-view-breaks.ts);
 * - `@schema.view`: a view the select reads in FROM, at any depth (in `uses` too); `%schema.table`: a table
 *   (#423: a DROP of either breaks the view);
 * - `#arms`: the arms of a set operation inside a CTE or subquery ({@link ArmsMark}), which join the view's `arms`;
 * - `$…`: where a name SQLite rewrites is written (`TextMark`, src/core/jsql-view-text.ts, #426); not kept.
 */
export type ViewUse = "\u0001"

/**
 * SQLT-86, #422: an arm list is `[head, ...arms]`: per arm, per output column, the `schema.table` whose `*` gives the
 * column, else `""`; the head (a string, so the walks over the arms pass it by) says what must stay as wide:
 * - `${ArmsHead}o${op}/${op}…`: a set operation, one op per arm after the first (`UNION ALL`, as SQLite names it);
 * - `${ArmsHead}c${name}`: a CTE's column list (the first arm) and its select (the second);
 * - `${ArmsHead}=`: the view's own column list and its select; the only break that does not block other ALTERs.
 */
export type ArmsHead = "\u0002"

/**
 * An arm list as one mark: head and arms joined by `|`, columns by `,`. Only an arm with a `*` can break, so a list
 * without one has no mark.
 */
export type ArmsMark<Arms extends readonly unknown[]> = [Exclude<ArmEntry<Arms>, "">] extends [never]
	? never
	: `${ViewUse}#${Joined<Arms, "|">}`

/** The entries of every arm of `Arms` (a union of arm lists distributes). */
export type ArmEntry<Arms> = Arms extends readonly (infer A)[] ? (A extends readonly (infer E)[] ? E : never) : never

/** The parts of `L` (strings, or lists of strings joined by `,`) joined by `D`. Tail-recursive (#192). */
type Joined<L extends readonly unknown[], D extends string, Acc extends string = never> = L extends readonly [
	infer H,
	...infer R extends readonly unknown[],
]
	? Joined<R, D, [Acc] extends [never] ? Part<H> : `${Acc}${D}${Part<H>}`>
	: [Acc] extends [never]
		? ""
		: Acc

type Part<H> = H extends readonly unknown[] ? Joined<H, ","> : H & string

/** `S` split at `D`. Tail-recursive (#192). */
type Split<
	S extends string,
	D extends string,
	Acc extends readonly string[] = [],
> = S extends `${infer H}${D}${infer R}` ? Split<R, D, [...Acc, H]> : [...Acc, S]

/** The arm lists of the marks `#arms` among `Keys`. */
type NestedArms<Keys> = Keys extends `${ViewUse}#${infer A}` ? SplitArms<Split<A, "|">> : never

/** A type parameter, so the mapped type keeps the tuple; the head stays a string. */
type SplitArms<Arms extends readonly string[]> = {
	[I in keyof Arms]: Arms[I] extends `${ArmsHead}${string}` ? Arms[I] : Split<Arms[I], ",">
}

/**
 * The `uses` and `arms` of a new view from its select's marked user types `Keys` and its top-level arm lists `Arms`
 * (its column list's, its set operation's; a union): `arms` is a union of arm lists, those and each nested one's
 * (a set operation, a CTE's column list), each kept only when it has a `*`.
 */
export type JsqlViewBreaksOf<Keys, Arms> = (
	Keys extends `${ViewUse}${infer R}` ? (R extends `${"#" | "$"}${string}` ? never : R) : never
) extends infer U // `$`: TextMark, #426
	? ([U] extends [never] ? {} : { uses: U }) & ViewArms<StarLists<Arms> | NestedArms<Keys>>
	: never

/** The arm lists of `A` (a union) that have a `*`. */
type StarLists<A> = A extends readonly unknown[] ? ([Exclude<ArmEntry<A>, "">] extends [never] ? never : A) : never

/**
 * SQLT-86, #422: why the arm lists `A` (a union) no longer read, `[3914 reason, 3915 reason]` (`never` in the second:
 * the ALTERs go on), else `never`. SQLite fails on a CTE's column list first (before the set operation under it),
 * then on a set operation, then on the view's own column list (the ranks of {@link ListBreak}; checked on 3.54).
 */
export type JsqlArmsBreak<A> =
	ListBreak<A> extends infer X
		? [Extract<X, readonly [1, ...unknown[]]>] extends [never]
			? [Extract<X, readonly [2, ...unknown[]]>] extends [never]
				? Reasons<Extract<X, readonly [3, ...unknown[]]>>
				: Reasons<Extract<X, readonly [2, ...unknown[]]>>
			: Reasons<Extract<X, readonly [1, ...unknown[]]>>
		: never

type Reasons<X> = [X] extends [never] ? never : LastOf<X> extends readonly [unknown, infer W, infer B] ? [W, B] : never

/** `[rank, 3914 reason, 3915 reason]` of each arm list of `A` whose arms differ in width. */
type ListBreak<A> = A extends readonly [
	infer H extends string,
	infer F extends readonly unknown[],
	...infer R extends readonly (readonly unknown[])[],
]
	? H extends `${ArmsHead}o${infer Ops}`
		? SetOpBreak<F, R, Split<Ops, "/">>
		: R extends readonly [infer S extends readonly unknown[]]
			? S["length"] extends F["length"]
				? never
				: H extends `${ArmsHead}c${infer Cte}`
					? `table ${Cte} has ${S["length"]} values for ${F["length"]} columns` extends infer W
						? [1, W, W]
						: never
					: [3, `expected ${F["length"]} columns but got ${S["length"]}`, never]
			: never
	: never

/**
 * A set operation whose arms differ: 3914 and 3915 give SQLite's text (#423, SQLT-86), which names the operator of the
 * last pair of adjacent arms that differ.
 */
type SetOpBreak<F extends readonly unknown[], R extends readonly (readonly unknown[])[], Ops> = [
	Exclude<R[number], { length: F["length"] }>,
] extends [never]
	? never
	: `SELECTs to the left and right of ${LastOp<[F, ...R], Ops>} do not have the same number of result columns` extends infer W
		? [2, W, W]
		: never

/** The operator between the last two adjacent arms of `Arms` that differ in width. Tail-recursive (#192). */
type LastOp<Arms extends readonly (readonly unknown[])[], Ops, Found extends string = ""> = Arms extends readonly [
	infer A extends readonly unknown[],
	infer B extends readonly unknown[],
	...infer R extends readonly (readonly unknown[])[],
]
	? Ops extends readonly [infer O extends string, ...infer OR]
		? LastOp<[B, ...R], OR, A["length"] extends B["length"] ? Found : O>
		: Found
	: Found

type ViewArms<A> = [A] extends [never] ? {} : { arms: A }

/**
 * SQLT-86, #419: why the relation `Tbl` (read as `Name`) can no longer be read, `[view, reason]`, else `null`: its own
 * `broken`, else that of a view it reads (SQLite fails on that view, and names it). SQLite does not check this at
 * CREATE VIEW (`pendingView`): the new view is then unreadable too.
 */
export type JsqlViewUnreadable<Db extends JsqlDatabaseShape, Tbl, Name extends string> = Db extends {
	pendingView: true
}
	? null
	: Tbl extends { broken: infer Why extends string }
		? [Name, Why]
		: Tbl extends { uses: infer U }
			? BrokenReads<Db, U> extends infer B
				? [B] extends [never]
					? null
					: LastOf<B>
				: null
			: null

/**
 * The broken views among the views `U` names (`@schema.view`), and among the views they read, as they are now (a view
 * dropped and created again reads what its new SQL reads). The depth is capped at 8 views (`D`): a chain of views over
 * views that deep is rare, and each level is one lookup per view read.
 */
type BrokenReads<Db extends JsqlDatabaseShape, U, D extends readonly 1[] = []> = U extends `@${infer S}.${infer V}`
	? JsqlDbGetData<Db, S, V> extends infer Data
		? Data extends { broken: infer Why extends string }
			? [V, Why]
			: D["length"] extends 8
				? never
				: Data extends { uses: infer U2 }
					? BrokenReads<Db, U2, [...D, 1]>
					: never
		: never
	: never

/**
 * Type parameters, so the mapped types distribute over a union of arm lists and keep the tuples (#419: `A[I]` mapped
 * in place gave an object with the array's methods, which the next ADD no longer read as an arm).
 */
export type RenamedArmList<A extends readonly unknown[], Tab extends string, N extends string> = {
	[I in keyof A]: A[I] extends readonly unknown[] ? RenamedArm<A[I], Tab, N> : A[I]
}

type RenamedArm<Arm extends readonly unknown[], Tab extends string, N extends string> = {
	[J in keyof Arm]: Arm[J] extends Tab ? N : Arm[J]
}

/** Each arm with a `*` over `Tab` one column wider (ADD) or narrower (DROP). */
export type WidenedArms<A extends readonly unknown[], Tab extends string, K extends "add" | "drop"> = {
	[I in keyof A]: A[I] extends readonly string[]
		? Tab extends A[I][number]
			? K extends "add"
				? [...A[I], Tab]
				: WithoutOne<A[I], Tab>
			: A[I]
		: A[I]
}

/** Tail-recursive (#192). */
type WithoutOne<
	A extends readonly string[],
	X extends string,
	Acc extends readonly string[] = [],
> = A extends readonly [infer H extends string, ...infer R extends readonly string[]]
	? H extends X
		? [...Acc, ...R]
		: WithoutOne<R, X, [...Acc, H]>
	: Acc

/** Each arm with its `*` over `Tab` now giving `N` columns. */
export type ExpandedArms<A extends readonly unknown[], Tab extends string, N extends readonly unknown[]> = {
	[I in keyof A]: A[I] extends readonly string[]
		? Tab extends A[I][number]
			? [...WithoutAll<A[I], Tab>, ...{ [J in keyof N]: Tab }]
			: A[I]
		: A[I]
}

type WithoutAll<
	A extends readonly string[],
	X extends string,
	Acc extends readonly string[] = [],
> = A extends readonly [infer H extends string, ...infer R extends readonly string[]]
	? WithoutAll<R, X, H extends X ? Acc : [...Acc, H]>
	: Acc
