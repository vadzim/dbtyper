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
 * - `@schema.view`: a view the select reads in FROM, at any depth (in `uses` too);
 * - `#arms`: the arms of a set operation inside a CTE or subquery ({@link ArmsMark}), which join the view's `arms`.
 */
export type ViewUse = "\u0001"

/**
 * The arms of a set operation (per arm, per output column, the `schema.table` whose `*` gives the column, else `""`)
 * as one mark: arms joined by `|`, columns by `,`. Only an arm with a `*` can break, so a set operation without one
 * has no mark.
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

/** A type parameter, so the mapped type keeps the tuple. */
type SplitArms<Arms extends readonly string[]> = { [I in keyof Arms]: Split<Arms[I], ","> }

/**
 * The `uses` and `arms` of a new view from its select's marked user types `Keys` and its top-level `Arms` (the column
 * list's and each arm of its set operation): `arms` is a union of arm lists, the top-level one and each nested set
 * operation's, kept only when one of them has a `*`.
 */
export type JsqlViewBreaksOf<Keys, Arms extends readonly unknown[]> = (
	Keys extends `${ViewUse}${infer R}` ? (R extends `#${string}` ? never : R) : never
) extends infer U
	? ([U] extends [never] ? {} : { uses: U }) & ViewArms<TopArms<Arms> | NestedArms<Keys>>
	: never

/** The column list's and the set operation's arms, when one of them has a `*`. */
type TopArms<Arms extends readonly unknown[]> = Arms extends readonly [unknown, unknown, ...unknown[]]
	? [Exclude<ArmEntry<Arms>, "">] extends [never]
		? never
		: Arms
	: never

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
