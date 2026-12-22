import type { JsqlDatabaseShape } from "./jsql-shapes.ts"
import type { DialectFact } from "./dialect.ts"
import type { Nullable, SqlTypeShape } from "./sql-type-shape.ts"
import type { LastOf, ObjectOf, OmitProp, PropertyPair as Pair, ReplaceProp } from "./type-utils.ts"
import type {
	JsqlSchemaRelationPairs,
	JsqlSchemaRelations,
	JsqlSchemaSetsOrder,
	JsqlSchemaWithSets,
} from "./jsql-sets.ts"
import type { JsqlDbGetData } from "./jsql-utils.ts"
import type { StarKeys, StarRef } from "./jsql-view-follow.ts"
import type { ViewColumnOf, ViewColumns } from "./jsql-view-lineage.ts"
import type { JsqlViewSettled } from "./jsql-view-follow-names.ts"
import type { ArmEntry, ExpandedArms, JsqlArmsBreak, RenamedArmList, WidenedArms } from "./jsql-view-reads.ts"

/*
 * SQLT-86: SQLite checks its views again after RENAME COLUMN and DROP COLUMN and rejects the ALTER when one no longer
 * parses; after ADD COLUMN, and after DROP TABLE and CREATE TABLE of the name, it checks nothing, and a view that no
 * longer matches fails when read. A SQLite view keeps, besides its columns' `follow` (SQLT-84, jsql-view-follow.ts):
 * - `uses`: the table columns its SQL names anywhere (select list, WHERE, JOIN ON, any expression, its subqueries and
 *   CTEs): `schema.table.column` named directly, `>schema.table.column` named through a view's, CTE's or subquery's
 *   column that SQLite names after that table column, and `@schema.view` of each view it reads (#419;
 *   jsql-view-reads.ts, parse-select-user-types.ts collect them);
 * - `arms`: when its select has a set operation (at any depth, #419) or the view a column list, a union of arm lists:
 *   per arm (the list is one) and per output column, the `schema.table` whose `*` gives the column, else `""`; the
 *   view reads only while the arms of each list are as wide;
 * - `broken`: why it can no longer be read (3914 at a read, parse-select-from.ts; a view that reads it fails too);
 * - `blocks`: while it is broken by anything but its own column list, SQLite's reason, and every later RENAME TO,
 *   RENAME COLUMN or DROP COLUMN of any table is 3915 (#422: SQLite checks every view before it rewrites the schema).
 * PostgreSQL views keep none of them.
 */

/** The `[name, relation]` pairs of every relation of the chain. */
type RelationPairs<Db extends JsqlDatabaseShape> = {
	[S in keyof Db["schemas"]]: JsqlSchemaRelationPairs<Db["schemas"][S]>
}[keyof Db["schemas"]]

/** One view (by name) whose `uses` meet `Match`, or `null`. */
type ViewUsing<Db extends JsqlDatabaseShape, Match extends string> =
	DialectFact<Db, "viewsFollowTables"> extends true
		? (
				RelationPairs<Db> extends infer P
					? P extends readonly [infer N, { kind: "view"; uses: infer U }]
						? [Extract<U, Match>] extends [never]
							? never
							: N
						: never
					: never
			) extends infer Names
			? [Names] extends [never]
				? null
				: LastOf<Names>
			: null
		: null

/** One member of the union `U` (`never` for none: `LastOf<never>` is not `never`). */
type OneOf<U> = [U] extends [never] ? never : LastOf<U>

/** SQLT-86: a view that reads column `Old` of `Tab` (`schema.table`) through a view, CTE or subquery (3912). */
export type JsqlViewBlockingRename<Db extends JsqlDatabaseShape, Tab extends string, Old extends string> = ViewUsing<
	Db,
	`>${Tab}.${Old}`
>

/** SQLT-86: a view that names column `Col` of `Tab` (`schema.table`) anywhere (3913). */
export type JsqlViewBlockingDrop<Db extends JsqlDatabaseShape, Tab extends string, Col extends string> = ViewUsing<
	Db,
	`${Tab}.${Col}` | `>${Tab}.${Col}`
>

/**
 * SQLT-86, #422: `[view, reason]` of the first view, in creation order, that blocks a RENAME TO, RENAME COLUMN or DROP
 * COLUMN (its `blocks`), else `null`. A view over such a view has none of its own: SQLite names the broken one.
 */
export type JsqlViewBlockingAlter<Db extends JsqlDatabaseShape> =
	DialectFact<Db, "viewsFollowTables"> extends true
		? {
				[S in keyof Db["schemas"]]: Blocking<JsqlSchemaRelationPairs<Db["schemas"][S]>> extends infer H extends
					readonly [string, string]
					? [H] extends [never]
						? never
						: FirstCreated<JsqlSchemaSetsOrder<Db["schemas"][S]>, H>
					: never
			}[keyof Db["schemas"]] extends infer R
			? [R] extends [never]
				? null
				: LastOf<R>
			: null
		: null

type Blocking<P> = P extends readonly [infer N extends string, { kind: "view"; blocks: infer B extends string }]
	? [N, B]
	: never

/** The pair of `H` whose name comes first in `O` (a schema without an order: any). Tail-recursive (#192). */
type FirstCreated<O extends readonly string[], H extends readonly [string, string]> = O extends readonly [
	infer N extends string,
	...infer R extends readonly string[],
]
	? N extends H[0]
		? Extract<H, readonly [N, unknown]>
		: FirstCreated<R, H>
	: LastOf<H>

/** What happened to the table `tab` (`schema.table`). */
type Change =
	| { kind: "column"; tab: string; old: string; new: string }
	| { kind: "table"; tab: string; new: string }
	| { kind: "add" | "drop"; tab: string }
	| { kind: "created"; tab: string; data: unknown }
	| { kind: "dropped" | "back"; tab: string }

/** SQLT-86: after RENAME COLUMN `Old` of `Tab` to `New`, the views name the new column. */
export type JsqlDbViewsUseColumn<
	Db extends JsqlDatabaseShape,
	Tab extends string,
	Old extends string,
	New extends string,
> = ViewsBroken<Db, { kind: "column"; tab: Tab; old: Old; new: New }>

/** SQLT-86: after RENAME TABLE `Tab` to `New` (both `schema.table`), the views name the new table. */
export type JsqlDbViewsUseTable<Db extends JsqlDatabaseShape, Tab extends string, New extends string> = ViewsBroken<
	Db,
	{ kind: "table"; tab: Tab; new: New }
>

/** SQLT-86: after ADD or DROP COLUMN of `Tab`, the arms with a `*` over it are one column wider or narrower. */
export type JsqlDbViewsWidth<
	Db extends JsqlDatabaseShape,
	Tab extends string,
	Kind extends "add" | "drop",
> = ViewsBroken<Db, { kind: Kind; tab: Tab }>

/**
 * SQLT-86, #423: after DROP TABLE or DROP VIEW `Sch`.`Tab`, the views that read it can no longer be read, and block
 * later ALTERs, until it is created again ({@link JsqlDbViewsTableCreated}, {@link JsqlDbViewsViewCreated}).
 */
export type JsqlDbViewsSourceDropped<Db extends JsqlDatabaseShape, Sch extends string, Tab extends string> = ViewsBroken<
	Db,
	{ kind: "dropped"; tab: `${Sch}.${Tab}` }
>

/** SQLT-86, #423: after CREATE VIEW `Sch`.`Tab`, the views a DROP VIEW of that name broke read again. */
export type JsqlDbViewsViewCreated<Db extends JsqlDatabaseShape, Sch extends string, Tab extends string> = ViewsBroken<
	Db,
	{ kind: "back"; tab: `${Sch}.${Tab}` }
>

/**
 * SQLT-86, SCHEMA-Q6: after CREATE TABLE `Sch`.`Tab` of a name views still read (the table was dropped), a `*` over
 * it gives the new table's columns, and a view that names a column the new table lacks can no longer be read.
 */
export type JsqlDbViewsTableCreated<Db extends JsqlDatabaseShape, Sch extends string, Tab extends string> =
	JsqlDbGetData<Db, Sch, Tab> extends infer D extends { kind: "table" }
		? ViewsBroken<Db, { kind: "created"; tab: `${Sch}.${Tab}`; data: D }>
		: Db

/** The marks of a view a change can meet: its uses, and `*schema.table` of each `*` (in `follow` or `arms`). */
type Marks<V> =
	| (V extends { uses: infer U } ? U : never)
	| (V extends { arms: infer A } ? `*${ArmEntry<A> & string}` : never)
	| (V extends { view_columns: infer VC extends ViewColumns } ? StarMark<VC[keyof VC]["follow"]> : never)

type StarMark<R> = R extends { star: infer T extends string } ? `*${T}` : never

type Match<Ch extends Change> = Ch extends { kind: "column"; old: infer O extends string }
	? `${Ch["tab"]}.${O}`
	: Ch extends { kind: "add" | "drop" }
		? `*${Ch["tab"]}`
		: Ch extends { kind: "dropped" | "back" }
			? `${"@" | "%"}${Ch["tab"]}`
			: `${Ch["tab"]}.${string}` | `>${Ch["tab"]}.${string}` | `*${Ch["tab"]}` | `%${Ch["tab"]}`

/** The marks of every view (one walk; never in a chain whose views do not follow their tables). */
type AnyMarks<Db extends JsqlDatabaseShape> = {
	[S in keyof Db["schemas"]]: JsqlSchemaRelations<Db["schemas"][S]> extends infer Data
		? Data extends { kind: "view" }
			? Marks<Data>
			: never
		: never
}[keyof Db["schemas"]]

type ViewsBroken<Db extends JsqlDatabaseShape, Ch extends Change> =
	DialectFact<Db, "viewsFollowTables"> extends true
		? [Extract<AnyMarks<Db>, Match<Ch>>] extends [never]
			? Db
			: ReplaceProp<Db, "schemas", ChangedSchemas<Db["schemas"], Ch>> extends infer R extends JsqlDatabaseShape
				? R
				: Db
		: Db

/** #192: the new state is built from `[key, value]` pairs, as in jsql-view-follow.ts. */
type ChangedSchemas<Schemas, Ch extends Change> = {
	[S in keyof Schemas]-?: [
		S,
		Schemas[S] extends { sets: infer Sets } ? ChangedSchema<Schemas[S], Sets, Ch> : Schemas[S],
	]
}[keyof Schemas] extends infer E extends Pair
	? ObjectOf<E>
	: never

type ChangedSchema<Schema, Sets, Ch extends Change> = {
	[T in keyof Sets]-?: [
		T,
		Sets[T] extends { kind: "view" }
			? [Extract<Marks<Sets[T]>, Match<Ch>>] extends [never]
				? Sets[T]
				: ViewChanged<Sets[T], Ch>
			: Sets[T],
	]
}[keyof Sets] extends infer E extends Pair
	? JsqlSchemaWithSets<Schema, ObjectOf<E>>
	: never

type ViewChanged<V, Ch extends Change> = Ch extends { kind: "column" | "table"; new: infer N extends string }
	? WithArms<WithUses<V, RenamedUses<V, Ch, N>>, Ch extends { kind: "table" } ? RenamedArms<V, Ch["tab"], N> : never>
	: Ch extends { kind: "add" | "drop" }
		? V extends { arms: infer A extends readonly unknown[] }
			? Rebroken<V, WidenedArms<A, Ch["tab"], Ch["kind"]>, KeptMissing<V>>
			: V
		: Ch extends { kind: "created"; data: infer D }
			? Recreated<V, Ch["tab"], D>
			: Ch extends { kind: "dropped" }
				? `no such table: ${Ch["tab"]}` extends infer W
					? WithBreak<V, [W, W]>
					: V
				: V extends { broken: `no such table: ${Ch["tab"]}` }
					? V extends { arms: infer A } ? Rebroken<V, A, never> : WithBreak<V, never>
					: V

type WithUses<V, U> = [U] extends [never] ? V : ReplaceProp<V, "uses", U>

type WithArms<V, A> = [A] extends [never] ? V : ReplaceProp<V, "arms", A>

type RenamedUses<V, Ch extends Change, N extends string> = V extends { uses: infer U }
	? Ch extends { kind: "column"; old: infer O extends string }
		? U extends `${Ch["tab"]}.${O}`
			? `${Ch["tab"]}.${N}`
			: U
		: U extends `${infer Gt extends ">" | ""}${Ch["tab"]}.${infer C}`
			? `${Gt}${N}.${C}`
			: U extends `%${Ch["tab"]}`
				? `%${N}`
				: U
	: never

type RenamedArms<V, Tab extends string, N extends string> = V extends { arms: infer A extends readonly unknown[] }
	? RenamedArmList<A, Tab, N>
	: never

/**
 * The view with its new `arms` and why it can no longer be read, again: `Missing` (a name a re-created table lacks)
 * first, else its arm lists' ({@link JsqlArmsBreak}); a view that reads again loses both.
 */
type Rebroken<V, A, Missing> =
	ReplaceProp<V, "arms", A> extends infer V2
		? WithBreak<V2, [Missing] extends [never] ? JsqlArmsBreak<A> : [Missing, Missing]>
		: V

/**
 * SQLT-86, #422: the view with `broken` (3914) and `blocks` (3915, the reason SQLite gives at a later ALTER) set from
 * `B` (`[reason, reason or never]`, `never`: it reads).
 */
type WithBreak<V, B> = [B] extends [never]
	? V extends { broken: unknown }
		? OmitProp<OmitProp<V, "broken">, "blocks">
		: V
	: B extends readonly [infer Why, infer Block]
		? [Block] extends [never]
			? OmitProp<ReplaceProp<V, "broken", Why>, "blocks">
			: ReplaceProp<ReplaceProp<V, "broken", Why>, "blocks", Block>
		: V

/**
 * The name a re-created table lacked, or the table or view dropped (#423), which an ADD or DROP COLUMN does not
 * change; with `Tab`, a re-CREATE of `Tab` keeps only another dropped one.
 */
type KeptMissing<V, Tab extends string = never> = V extends {
	broken: infer Why extends ([Tab] extends [never] ? `no such column: ${string}` : never) | `no such table: ${string}`
}
	? Why extends `no such table: ${Tab}`
		? never
		: Why
	: never

/** CREATE TABLE of `Tab` again: `*` re-expands, `arms` widen, and a name the new table `D` lacks breaks the view. */
type Recreated<V, Tab extends string, D> = D extends {
	columns: infer DC extends Record<string, SqlTypeShape>
	order: infer DO extends readonly string[]
}
	? (
			V extends { uses: infer U }
				? U extends `${">" | ""}${Tab}.${infer C}`
					? C extends keyof DC
						? never
						: `no such column: ${C}`
					: never
				: never
		) extends infer Found
		? ([Found] extends [never] ? KeptMissing<V, Tab> : Found) extends infer Missing
		? Reexpanded<V, Tab, D, DC, DO> extends infer V2
			? V2 extends { arms: infer A extends readonly unknown[] }
				? Rebroken<V2, ExpandedArms<A, Tab, DO>, OneOf<Missing>>
				: WithBreak<V2, [Missing] extends [never] ? never : [OneOf<Missing>, OneOf<Missing>]>
			: V
		: V
		: V
	: V

/** The key a re-expanded column has until the view is named again (no column key holds a NUL). */
type NewKey<Col extends string> = `\u0000${Col}`

/**
 * The view's `*` columns of `Tab` replaced, at the place of the first, by the new table's columns (nullable where the
 * `*` was on the optional side of an outer join), then named again as SQLite does.
 */
type Reexpanded<
	V,
	Tab extends string,
	D,
	DC extends Record<string, SqlTypeShape>,
	DO extends readonly string[],
> = V extends {
	columns: infer C
	order: infer O extends readonly string[]
	view_columns: infer VC extends ViewColumns
}
	? StarKeys<VC, Tab> extends infer Gone extends string
		? [Gone] extends [never]
			? V
			: (
						VC[Gone & keyof VC]["follow"] extends { nullable: infer N extends boolean } ? N : false
				  ) extends infer N extends boolean
				? {
						[I in keyof DO]: [
							NewKey<DO[I]>,
							N extends true ? Nullable<DC[DO[I] & keyof DC]> : DC[DO[I] & keyof DC],
							DO[I] extends keyof Spelled<D> ? Spelled<D>[DO[I]] : DO[I],
						]
					}[number] extends infer New extends readonly [string, SqlTypeShape, unknown]
					? Spliced<O, Gone, { [I in keyof DO]: NewKey<DO[I]> }> extends infer O2 extends readonly string[]
						? JsqlViewSettled<
								ReplaceProp<
									ReplaceProp<
										ReplaceProp<
											WithoutSpelled<V, Gone>,
											"columns",
											ObjectOf<Exclude<Own<C>, readonly [Gone, unknown]> | Two<New, 1>>
										>,
										"order",
										O2
									>,
									"view_columns",
									ObjectOf<
										| Exclude<Own<VC>, readonly [Gone, unknown]>
										| (New extends readonly [infer K, unknown, unknown]
												? [
														K,
														ViewColumnOf<
															`${Tab}.${K extends NewKey<infer Col> ? Col : never}`,
															StarRef<Tab, N>
														>,
													]
												: never)
									>
								>,
								O2,
								Two<New, 2>
							>
						: V
					: V
				: V
		: V
	: V

type Spelled<D> = D extends { spelled: infer S } ? S : {}

type Own<T> = { [P in keyof T]-?: [P, T[P]] }[keyof T]

type Two<New, I extends 1 | 2> = New extends readonly [infer K, infer T, infer S] ? [K, I extends 1 ? T : S] : never

/** The view without the `spelled` entries of the keys `K`. */
type WithoutSpelled<V, K> = V extends { spelled: infer S }
	? ReplaceProp<V, "spelled", ObjectOf<Exclude<Own<S>, readonly [K, unknown]>>>
	: V

/** `O` with the keys `Gone` out and `New` at the place of the first of them. Tail-recursive (#192). */
type Spliced<
	O extends readonly string[],
	Gone extends string,
	New extends readonly string[],
	Acc extends readonly string[] = [],
	Done extends boolean = false,
> = O extends readonly [infer H extends string, ...infer R extends readonly string[]]
	? H extends Gone
		? Spliced<R, Gone, New, Done extends true ? Acc : [...Acc, ...New], true>
		: Spliced<R, Gone, New, [...Acc, H], Done>
	: Acc
