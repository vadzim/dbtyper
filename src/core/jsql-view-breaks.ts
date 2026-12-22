import type { JsqlDatabaseShape } from "./jsql-shapes.ts"
import type { DialectFact } from "./dialect.ts"
import type { SqlTypeShape } from "./sql-type-shape.ts"
import type { LastOf, ObjectOf, PropertyPair as Pair, ReplaceProp } from "./type-utils.ts"
import type {
	JsqlSchemaRelationPairs,
	JsqlSchemaRelations,
	JsqlSchemaSetsOrder,
	JsqlSchemaWithSets,
} from "./jsql-sets.ts"
import type { JsqlDbGetData } from "./jsql-utils.ts"
import type { StarViewRead, ViewColumns } from "./jsql-view-lineage.ts"
import type { JsqlViewReexpanded } from "./jsql-view-reexpand.ts"
import type { ArmEntry, ExpandedArms, JsqlArmsBreak, RenamedArmList, WidenedArms } from "./jsql-view-reads.ts"

/*
 * SQLT-86: SQLite checks its views again after RENAME COLUMN and DROP COLUMN and rejects the ALTER when one no longer
 * parses; after ADD COLUMN, and after DROP TABLE and CREATE TABLE of the name, it checks nothing, and a view that no
 * longer matches fails when read. A SQLite view keeps, besides its columns' `follow` (SQLT-84, jsql-view-follow.ts):
 * - `uses`: the table columns its SQL names anywhere (select list, WHERE, JOIN ON, any expression, its subqueries and
 *   CTEs): `schema.table.column` named directly, `>schema.table.column` named through a view's, CTE's or subquery's
 *   column that SQLite names after that table column, `=schema.table.column` named by a `JOIN … USING` (#433), and
 *   `@schema.view` of each view it reads (#419;
 *   jsql-view-reads.ts, parse-select-user-types.ts collect them);
 * - `arms`: when its select has a set operation (at any depth, #419) or the view a column list, a union of arm lists:
 *   per arm (the list is one) and per output column, the `schema.table` whose `*` gives the column, else `""`; the
 *   view reads only while the arms of each list are as wide;
 * - `gone` (#427): the sources (`schema.name`, a table or a view) a DROP removed and no CREATE gave back;
 * - `sources` (#431): when it reads more than one source, all of them in the order SQLite resolves them, so that 3914
 *   names the first one that is gone (jsql-view-reads.ts `SourceMark`);
 * - `lacks` (#427): `[schema.name, column]` of each name it uses that a source created again does not have;
 * - `broken`: why it can no longer be read (3914 at a read, parse-select-from.ts; a view that reads it fails too);
 * - `blocks`: while it is broken by anything but its own column list, SQLite's reason, and every later RENAME TO,
 *   RENAME COLUMN or DROP COLUMN of any table is 3915 (#422: SQLite checks every view before it rewrites the schema).
 * `arms`, `gone` and `lacks` are the facts; `broken` and `blocks` are derived from all three after every change that
 * touches one ({@link Settled}), and kept so a query does not derive them again at each read of a view.
 * PostgreSQL views keep none of them.
 */

/**
 * The first view, in creation order (as SQLite checks them, and as 3915 names one, SQLT-86), whose `uses` meet
 * `Match`, or `null`. #428: one member of the union of all such views was taken, which differed between TypeScript
 * versions, so 3912 and 3913 named another view under another compiler.
 */
type ViewUsing<Db extends JsqlDatabaseShape, Match extends string> =
	DialectFact<Db, "viewsFollowTables"> extends true
		? {
				[S in keyof Db["schemas"]]: (
					JsqlSchemaRelationPairs<Db["schemas"][S]> extends infer P
						? P extends readonly [infer N extends string, { kind: "view"; uses: infer U }]
							? [Extract<U, Match>] extends [never]
								? never
								: N
							: never
						: never
				) extends infer Names extends string
					? [Names] extends [never]
						? never
						: FirstNamed<JsqlSchemaSetsOrder<Db["schemas"][S]>, Names>
					: never
			}[keyof Db["schemas"]] extends infer R
			? [R] extends [never]
				? null
				: LastOf<R>
			: null
		: null

/** The name of `Names` that comes first in `O` (a schema without an order: any). Tail-recursive (#192). */
type FirstNamed<O extends readonly string[], Names extends string> = O extends readonly [
	infer N extends string,
	...infer R extends readonly string[],
]
	? N extends Names
		? N
		: FirstNamed<R, Names>
	: LastOf<Names>

/** One member of the union `U` (`never` for none: `LastOf<never>` is not `never`). */
type OneOf<U> = [U] extends [never] ? never : LastOf<U>

/**
 * SQLT-86: `[view, how]` of the first view, in creation order, that reads column `Old` of `Tab` (`schema.table`)
 * through a view, CTE or subquery (`how` "through", 3912) or joins on it with USING ("using", #433: 3916; SQLite
 * checks the join first, so a view that does both gives 3916), else `null`.
 */
export type JsqlViewBlockingRename<Db extends JsqlDatabaseShape, Tab extends string, Old extends string> =
	ViewUsing<Db, `${">" | "="}${Tab}.${Old}`> extends infer V extends string
		? // the first view with a USING mark is that view only when it has one itself
			[V, ViewUsing<Db, `=${Tab}.${Old}`> extends V ? "using" : "through"]
		: null

/** SQLT-86: a view that names column `Col` of `Tab` (`schema.table`) anywhere (3913). */
export type JsqlViewBlockingDrop<Db extends JsqlDatabaseShape, Tab extends string, Col extends string> = ViewUsing<
	Db,
	`${"" | ">" | "="}${Tab}.${Col}`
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

/** What happened to the source `tab` (`schema.name`). */
type Change =
	| { kind: "column"; tab: string; old: string; new: string }
	| { kind: "table"; tab: string; new: string }
	| { kind: "add"; tab: string; db: unknown }
	| { kind: "drop"; tab: string }
	| { kind: "created"; tab: string; data: unknown }
	| { kind: "dropped"; tab: string }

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

/**
 * SQLT-86: after ADD or DROP COLUMN of `Tab`, the arms with a `*` over it are one column wider or narrower, and (#427)
 * an added column is no longer one the views lack. `Db` is the state after the change.
 */
export type JsqlDbViewsWidth<
	Db extends JsqlDatabaseShape,
	Tab extends string,
	Kind extends "add" | "drop",
> = ViewsBroken<Db, Kind extends "add" ? { kind: "add"; tab: Tab; db: Db } : { kind: "drop"; tab: Tab }>

/** SQLT-86, #423: after DROP TABLE or VIEW `Sch`.`Tab`, the views that read it break until it is created again. */
export type JsqlDbViewsSourceDropped<
	Db extends JsqlDatabaseShape,
	Sch extends string,
	Tab extends string,
> = ViewsBroken<Db, { kind: "dropped"; tab: `${Sch}.${Tab}` }>

/**
 * SQLT-86, SCHEMA-Q6, #427: after CREATE TABLE or CREATE VIEW `Sch`.`Tab` of a name views still read (it was dropped,
 * as a table or a view: SQLite looks a name up whatever it names), a `*` over it gives the new source's columns, and
 * a view that names a column the new source lacks can no longer be read.
 */
export type JsqlDbViewsSourceCreated<Db extends JsqlDatabaseShape, Sch extends string, Tab extends string> =
	JsqlDbGetData<Db, Sch, Tab> extends infer D extends { kind: "table" | "view" }
		? ViewsBroken<Db, { kind: "created"; tab: `${Sch}.${Tab}`; data: D }>
		: Db

/**
 * The marks of a view a change can meet: its uses, `*schema.table` of each `*` (in `follow` or `arms`, and #431 of a
 * `*` over a view, in `reads`) and `!schema.table` of each source it lacks a name of.
 */
type Marks<V> =
	| (V extends { uses: infer U } ? U : never)
	| (V extends { arms: infer A } ? `*${ArmEntry<A> & string}` : never)
	| (V extends { view_columns: infer VC extends ViewColumns }
			? StarMark<VC[keyof VC]["follow"]> | Extract<VC[keyof VC]["reads"], StarViewRead> // #431: `*` over a view
			: never)
	| (V extends { lacks: infer L } ? (L extends readonly [infer T extends string, unknown] ? `!${T}` : never) : never)

type StarMark<R> = R extends { star: infer T extends string } ? `*${T}` : never

type Match<Ch extends Change> = Ch extends { kind: "column"; old: infer O extends string }
	? `${Ch["tab"]}.${O}`
	: Ch extends { kind: "add" | "drop" }
		? `*${Ch["tab"]}` | `!${Ch["tab"]}`
		: Ch extends { kind: "dropped" }
			? `${"@" | "%"}${Ch["tab"]}`
			: `${"" | ">" | "="}${Ch["tab"]}.${string}` | `${"*" | "%" | "@"}${Ch["tab"]}`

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

/**
 * #427: a change updates the facts a break is made of (`arms`, `gone`, `lacks`) and {@link Settled} derives `broken`
 * and `blocks` from all of them again, so no change overwrites another one's reason.
 */
type ViewChanged<V, Ch extends Change> = Ch extends { kind: "column" | "table"; new: infer N extends string }
	? Ch extends { kind: "table" }
		? WithSources<WithArms<WithUses<V, RenamedUses<V, Ch, N>>, RenamedArms<V, Ch["tab"], N>>, Ch["tab"], N>
		: WithUses<V, RenamedUses<V, Ch, N>>
	: Ch extends { kind: "add" | "drop" }
		? Settled<
				V,
				V extends { arms: infer A extends readonly unknown[] } ? WidenedArms<A, Ch["tab"], Ch["kind"]> : never,
				Gone<V>,
				Ch extends { kind: "add"; db: infer Db } ? LacksAfterAdd<Lacks<V>, Ch["tab"], Db> : Lacks<V>
			>
		: Ch extends { kind: "created"; data: infer D }
			? Recreated<V, Ch["tab"], D>
			: Ch extends { kind: "dropped" }
				? Settled<V, ArmsOf<V>, Gone<V> | Ch["tab"], Lacks<V>>
				: V

/** #431: the view's `sources` with `Tab` renamed to `N`. */
type WithSources<V, Tab extends string, N extends string> = V extends { sources: infer O extends readonly string[] }
	? Tab extends O[number]
		? ReplaceProp<V, "sources", { [I in keyof O]: O[I] extends Tab ? N : O[I] }>
		: V
	: V

type WithUses<V, U> = [U] extends [never] ? V : ReplaceProp<V, "uses", U>

type WithArms<V, A> = [A] extends [never] ? V : ReplaceProp<V, "arms", A>

type RenamedUses<V, Ch extends Change, N extends string> = V extends { uses: infer U }
	? Ch extends { kind: "column"; old: infer O extends string }
		? U extends `${Ch["tab"]}.${O}`
			? `${Ch["tab"]}.${N}`
			: U
		: U extends `${infer Gt extends ">" | "=" | ""}${Ch["tab"]}.${infer C}`
			? `${Gt}${N}.${C}`
			: U extends `%${Ch["tab"]}`
				? `%${N}`
				: U
	: never

type RenamedArms<V, Tab extends string, N extends string> = V extends { arms: infer A extends readonly unknown[] }
	? RenamedArmList<A, Tab, N>
	: never

/** #427: the sources (`schema.name`) dropped and not created again. */
type Gone<V> = V extends { gone: infer G } ? G : never

/** #427: `[schema.name, column]` of each name the view uses that a source created again lacks. */
type Lacks<V> = V extends { lacks: infer L } ? L : never

type ArmsOf<V> = V extends { arms: infer A } ? A : never

/**
 * The names `L` still lacks after ADD COLUMN of `Tab` (the state `Db` after it). `Tab` is split at its first `.`: a
 * schema whose name holds one keeps the view broken, which a later CREATE of the source settles.
 */
type LacksAfterAdd<L, Tab extends string, Db> = [Extract<L, readonly [Tab, unknown]>] extends [never]
	? L
	: Tab extends `${infer S}.${infer T}`
		? Db extends JsqlDatabaseShape
			? JsqlDbGetData<Db, S, T> extends { columns: infer DC }
				? L extends readonly [Tab, infer C]
					? C extends keyof DC
						? never
						: L
					: L
				: L
			: L
		: L

/**
 * SQLT-86, #422, #427: the view with its facts `A` (arms), `G` (gone), `L` (lacks) and the `broken` (3914) and `blocks`
 * (3915) they give; a fact or reason that is `never` is left out. The reason is the first SQLite meets: a source that
 * is gone (FROM is resolved first; of several, #431: the first in SQLite's order, the view's `sources`), then a name a
 * source lacks, then the arm lists ({@link JsqlArmsBreak}).
 */
type Settled<V, A, G, L> = (
	[G] extends [never]
		? [L] extends [never]
			? JsqlArmsBreak<A>
			: OneOf<L> extends readonly [unknown, infer C extends string]
				? [`no such column: ${C}`, `no such column: ${C}`]
				: never
		: `no such table: ${FirstGone<V, G & string> & string}` extends infer W
			? [W, W]
			: never
) extends infer B
	? { [P in keyof V]-?: [P, V[P]] }[keyof V] extends infer E extends Pair
		? ObjectOf<
				| Exclude<E, readonly ["arms" | "gone" | "lacks" | "broken" | "blocks", unknown]>
				| Field<"arms", A>
				| Field<"gone", G>
				| Field<"lacks", L>
				| (B extends readonly [infer Why, infer Block] ? ["broken", Why] | Field<"blocks", Block> : never)
			>
		: V
	: V

/** #431: the gone source `G` that comes first in the view's `sources` (a view that reads one source has none). */
type FirstGone<V, G extends string> = V extends { sources: infer O extends readonly string[] }
	? FirstNamed<O, G>
	: OneOf<G>

type Field<K extends string, X> = [X] extends [never] ? never : [K, X]

/**
 * CREATE TABLE or VIEW of `Tab` again (#427: either, whichever the dropped one was): it is no longer gone, `*`
 * re-expands, `arms` widen, and the names the new source `D` lacks replace those its earlier one lacked.
 */
type Recreated<V, Tab extends string, D> = D extends {
	columns: infer DC extends Record<string, SqlTypeShape>
	order: infer DO extends readonly string[]
}
	? JsqlViewReexpanded<V, Tab, D, DC, DO> extends infer V2
		? Settled<
				V2,
				V2 extends { arms: infer A extends readonly unknown[] } ? ExpandedArms<A, Tab, DO> : never,
				Exclude<Gone<V>, Tab>,
				| Exclude<Lacks<V>, readonly [Tab, unknown]>
				| (V extends { uses: infer U }
						? U extends `${">" | "=" | ""}${Tab}.${infer C}`
							? C extends keyof DC
								? never
								: [Tab, C]
							: never
						: never)
			>
		: V
	: V
