import type { LastOf } from "./type-utils.ts"
import type { JsqlDatabaseShape } from "./jsql-shapes.ts"
import type { JsqlDbGetData } from "./jsql-utils.ts"

/*
 * SQLT-86, #419, #428: what a SQLite CREATE VIEW collects about its select, besides `follow` (jsql-view-follow.ts), and
 * whether a view can be read (3914). A select result carries them in its own field, `view_marks` (a union of the
 * marks below), next to the user types (#207) that travel the same way (parse-select-user-types.ts: every clause,
 * subquery and CTE of a CREATE VIEW); the view keeps them as `uses` and `arms` (`JsqlViewBreaksOf`).
 */

/** A table column the view names, `schema.table.column` (the view's `uses`, jsql-view-breaks.ts). */
export type ColumnMark<R extends string> = { column: R }

/**
 * A view's, CTE's or subquery's column the view names, by the table column `schema.table.column` SQLite names it after
 * (its `follow`), which a RENAME COLUMN renames under the view.
 */
export type ThroughMark<R extends string> = { through: R }

/**
 * SQLT-86, #433: a table column a `JOIN … USING` names, `schema.table.column`:
 * SQLite rejects a RENAME COLUMN of it with its own text (3916) and a DROP COLUMN of it as a use (3913).
 */
export type UsingMark<R extends string> = { using: R }

/**
 * SQLT-86, #432: a USING column `R` (`schema.table.column`) of a left FROM item when another left item, the table
 * `Other` (`[schema.table, schema, table]`), has it too: SQLite binds the column to the leftmost item that has it at
 * each read, so a RENAME or DROP COLUMN of `R` fails only when no other such item has it then (one mark per other).
 */
export type UsingAnyMark<R extends string, Other extends readonly [string, string, string]> = {
	usingAny: R
	other: Other
}

/** A view the select reads in FROM, at any depth, `schema.view` (#423: a DROP breaks it). */
export type ViewReadMark<R extends string> = { view: R }

/** A table the select reads in FROM, at any depth, `schema.table` (#423). */
export type TableMark<R extends string> = { table: R }

/**
 * SQLT-86, #431: a source (a table or a view, `schema.name`) a FROM item names, at any depth, with its place in the
 * order SQLite resolves the sources (it names the first missing one, 3914): `key`, one {@link SourceStep} per level,
 * outermost first. SQLite walks a select's FROM items left to right (a derived table, a view and a CTE read there
 * in place), then the subqueries of its expressions (select list, WHERE, GROUP BY, HAVING, ORDER BY, LIMIT, in that
 * order), then those of the JOIN … ON conditions; a set operation from its last arm to its first (an ORDER BY of the
 * set operation with its last arm); checked on 3.54.
 */
export type SourceMark<R extends string = string, K extends readonly SourceStep[] = readonly SourceStep[]> = {
	source: R
	key: K
}

/**
 * One level of a {@link SourceMark}'s key: the rank of the part it is in ({@link SourceRank}) and its place (the view's
 * text from it on, as the lexer's tokens keep it; `""` where the rank alone orders it). At one level, a smaller rank
 * comes first, and of one rank the earlier place (the longer text).
 */
export type SourceStep = readonly [string, string]

/**
 * The ranks, in order. Within a select: `from` (a FROM item), `expr` (a subquery of an expression), `on` (of a JOIN
 * condition), `cte` (a CTE's own select, read where it is named, else last: SQLite reads no CTE that is not named).
 * Within a set operation: `lastArm`, `expr` (its ORDER BY, LIMIT), `arms` (the arms before it).
 */
export type SourceRank = { from: "1"; lastArm: "2"; expr: "3"; arms: "4"; on: "5"; cte: "6" }

/** The marks `M` with the step `S` in front of each source mark's key. */
export type SourceStepped<M, S extends SourceStep> =
	M extends SourceMark<infer R, infer K> ? SourceMark<R, [S, ...K]> : M

/** The select result `Res` with the step `S` in front of each of its source marks' keys. */
export type SourcesStepped<Res, S extends SourceStep> = Res extends { view_marks: infer M }
	? { [K in keyof Res]: K extends "view_marks" ? SourceStepped<M, S> : Res[K] }
	: Res

/** Whether rank `A` comes before rank `B` (both one digit). */
type RankBefore<A extends string, B extends string> = "123456" extends `${string}${A}${string}${B}${string}`
	? true
	: false

/** Whether the key `A` comes before the key `B`; a key that is the start of the other comes first. Tail-recursive. */
type KeyBefore<A extends readonly SourceStep[], B extends readonly SourceStep[]> = A extends readonly [
	infer SA extends SourceStep,
	...infer RA extends readonly SourceStep[],
]
	? B extends readonly [infer SB extends SourceStep, ...infer RB extends readonly SourceStep[]]
		? SA[0] extends SB[0]
			? SA[1] extends SB[1]
				? KeyBefore<RA, RB>
				: SA[1] extends `${string}${SB[1]}`
					? true
					: false
			: RankBefore<SA[0], SB[0]>
		: false
	: B extends readonly [unknown, ...unknown[]]
		? true
		: false

/**
 * SQLT-86, #431: the view's `sources`, the source names of its marks `Marks` in SQLite's order ({@link SourceMark}),
 * when it reads more than one (else `{}`): which one 3914 names when several are missing (jsql-view-breaks.ts).
 */
type JsqlViewSourcesOf<Marks> =
	Extract<Marks, SourceMark> extends infer S extends SourceMark ? { sources: SourcesInOrder<S> } : {}

/** Whether the union `N` has at most one member (`All`: all of it). */
type OneOrNone<N, All = N> = [N] extends [never]
	? true
	: N extends unknown
		? [Exclude<All, N>] extends [never]
			? true
			: false
		: never

/** The sources of `S` in order: the first, then those of the rest. At most 16 (`Acc`). Tail-recursive (#192). */
type SourcesInOrder<S extends SourceMark, Acc extends readonly string[] = []> = [S] extends [never]
	? Acc
	: Acc["length"] extends 16
		? Acc
		: Earliest<S, S> extends infer F extends string
			? [F] extends [never]
				? Acc
				: SourcesInOrder<Exclude<S, { source: LastOf<F> }>, [...Acc, LastOf<F> & string]>
			: Acc

/** The sources of the marks of `S` that no mark of `All` comes before. */
type Earliest<S extends SourceMark, All extends SourceMark> = S extends unknown
	? true extends (All extends unknown ? KeyBefore<All["key"], S["key"]> : never)
		? never
		: S["source"]
	: never

/** The arms of a set operation or of a column list inside a CTE or subquery, which join the view's `arms`. */
type ArmsMark<A extends ArmList> = { arms: A }

/**
 * SQLT-86, #422: an arm list is `[head, ...arms]`: per arm, per output column, the `schema.table` whose `*` gives the
 * column, else `""`; the head (a string, so the walks over the arms pass it by) says what must stay as wide:
 * - `${ArmsHead}o${op}/${op}…`: a set operation, one op per arm after the first (`UNION ALL`, as SQLite names it);
 * - `${ArmsHead}c${name}`: a CTE's column list (the first arm) and its select (the second);
 * - `${ArmsHead}=`: the view's own column list and its select; the only break that does not block other ALTERs.
 */
export type ArmsHead = "\u0002"

type ArmList = readonly unknown[]

/** The mark of the arm lists `Arms` (a union distributes): only an arm with a `*` can break, so one without has none. */
export type ArmsMarkOf<Arms> = Arms extends ArmList
	? [Exclude<ArmEntry<Arms>, "">] extends [never]
		? never
		: ArmsMark<Arms>
	: never

/** The entries of every arm of `Arms` (a union of arm lists distributes). */
export type ArmEntry<Arms> = Arms extends readonly (infer A)[] ? (A extends readonly (infer E)[] ? E : never) : never

/**
 * The marks a view keeps as its `uses` (jsql-view-breaks.ts, jsql-view-walk.ts match on them): the table columns,
 * view, CTE and subquery columns and USING columns it names, and the views and tables it reads. #432: kept as the
 * typed marks of its select, not as prefixed strings.
 */
export type UseMark =
	| ColumnMark<string>
	| ThroughMark<string>
	| UsingMark<string>
	| UsingAnyMark<string, readonly [string, string, string]>
	| ViewReadMark<string>
	| TableMark<string>

/**
 * The `uses`, `arms` and (#431) `sources` of a new view from its select's marks `Marks` and its top-level arm lists
 * `Arms` (its column list's, its set operation's; a union): `arms` is a union of arm lists, those and each nested
 * one's (a set operation, a CTE's column list), each kept only when it has a `*`.
 */
export type JsqlViewBreaksOf<Marks, Arms> =
	Extract<Marks, UseMark> extends infer U
		? ([U] extends [never] ? {} : { uses: U }) &
				ViewArms<StarLists<Arms> | (Marks extends ArmsMark<infer A> ? A : never)> &
				(OneOrNone<Extract<U, ViewReadMark<string> | TableMark<string>>> extends true
					? {}
					: JsqlViewSourcesOf<Marks>)
		: never

/** `S` split at `D` (the operators of a set operation's head). Tail-recursive (#192). */
type Split<
	S extends string,
	D extends string,
	Acc extends readonly string[] = [],
> = S extends `${infer H}${D}${infer R}` ? Split<R, D, [...Acc, H]> : [...Acc, S]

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
 * The broken views among the views `U` names ({@link ViewReadMark}), and among the views they read, as they are now (a view
 * dropped and created again reads what its new SQL reads). The depth is capped at 8 views (`D`): a chain of views over
 * views that deep is rare, and each level is one lookup per view read.
 */
type BrokenReads<Db extends JsqlDatabaseShape, U, D extends readonly 1[] = []> =
	U extends ViewReadMark<`${infer S}.${infer V}`>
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
