import type { JsqlDatabaseShape } from "./jsql-shapes.ts"
import type { DialectFact } from "./dialect.ts"
import type { SqlTypeShape } from "./sql-type-shape.ts"
import type { LastOf, ObjectOf, PropertyPair as Pair, ReplaceProp } from "./type-utils.ts"
import type { JsqlSchemaRelationPairs, JsqlSchemaSetsOrder } from "./jsql-sets.ts"
import type { JsqlDbGetColumnType } from "./jsql-columns-db.ts"
import type { StarViewRead, ViewColumns } from "./jsql-view-lineage.ts"
import type { JsqlViewReexpanded } from "./jsql-view-reexpand.ts"
import type { ViewChange } from "./jsql-view-walk.ts"
import type {
	ArmEntry,
	ColumnMark,
	ExpandedArms,
	JsqlArmsBreak,
	RenamedArmList,
	TableMark,
	ThroughMark,
	UsingAnyMark,
	UsingMark,
	ViewReadMark,
	WidenedArms,
} from "./jsql-view-reads.ts"

/*
 * SQLT-86: SQLite checks its views again after RENAME COLUMN and DROP COLUMN and rejects the ALTER when one no longer
 * parses; after ADD COLUMN, and after DROP TABLE and CREATE TABLE of the name, it checks nothing, and a view that no
 * longer matches fails when read. A SQLite view keeps, besides its columns' `follow` (SQLT-84, jsql-view-follow.ts):
 * - `uses`: the table columns its SQL names anywhere (select list, WHERE, JOIN ON, any expression, its subqueries and
 *   CTEs), as the typed marks of jsql-view-reads.ts (`UseMark`, #432): `ColumnMark` named directly, `ThroughMark`
 *   named through a view's, CTE's or subquery's column that SQLite names after that table column, `UsingMark` named
 *   by a `JOIN … USING` (#433), and `ViewReadMark` / `TableMark` of each view and table it reads (#419, #423;
 *   parse-select-user-types.ts collects them);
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
 * SQLT-86: what blocks an ALTER of the column `Col` of `Tab` (`schema.table`; `Kind`: "table" for RENAME TO, which
 * checks only the views SQLite cannot read), in one walk over the views (#432):
 * - `[view, "alter", reason]`: #422, a view that cannot be read (its `blocks`); SQLite checks every view before it
 *   rewrites the schema, so any such view blocks a RENAME TO, RENAME COLUMN or DROP COLUMN of any table (3915); a view
 *   over such a view has none of its own: SQLite names the broken one;
 * - RENAME COLUMN: `[view, "through"]`, a view that reads the column through a view, CTE or subquery (3912), or
 *   `[view, "using"]`, one that joins on it with USING (#433: 3916; SQLite checks the join first, so a view that does
 *   both gives 3916);
 * - DROP COLUMN: `[view, "use"]`, a view that names the column anywhere (3913);
 * - else `null`.
 * Of several, the first view in creation order (as SQLite checks them; #428: one member of the union of all such views
 * was taken, which differed between TypeScript versions); a 3915 view comes before the others.
 */
export type JsqlViewBlocking<
	Db extends JsqlDatabaseShape,
	Kind extends "table" | "rename" | "drop",
	Tab extends string,
	Col extends string,
> =
	DialectFact<Db, "viewsFollowTables"> extends true
		? {
				[S in keyof Db["schemas"]]: Tagged<
					JsqlSchemaRelationPairs<Db["schemas"][S]>,
					Kind,
					`${Tab}.${Col}`,
					[Db, Col]
				> extends infer H extends Blocker
					? [H] extends [never]
						? never
						: [Extract<H, AlterBlocker>] extends [never]
							? FirstCreated<JsqlSchemaSetsOrder<Db["schemas"][S]>, H>
							: FirstCreated<JsqlSchemaSetsOrder<Db["schemas"][S]>, Extract<H, AlterBlocker>>
					: never
			}[keyof Db["schemas"]] extends infer R
			? [R] extends [never]
				? null
				: [Extract<R, AlterBlocker>] extends [never]
					? LastOf<R>
					: LastOf<Extract<R, AlterBlocker>>
			: null
		: null

type Blocker = readonly [string, string] | AlterBlocker

type AlterBlocker = readonly [string, "alter", string]

/**
 * `[name, how]` of a view of the relation pairs `P` that blocks the ALTER of `Ref` (see {@link JsqlViewBlocking}); `At`:
 * the state before it and the column.
 */
type Tagged<P, Kind, Ref extends string, At extends readonly [unknown, string]> = P extends readonly [
	infer N extends string,
	infer V extends { kind: "view" },
]
	? V extends { blocks: infer B extends string }
		? [N, "alter", B]
		: Kind extends "table"
			? never
			: V extends { uses: infer U }
				? UseTag<U, Kind, Ref, SharedBlocked<Extract<U, { usingAny: Ref }>, At>> extends infer How extends
						string
					? [How] extends [never]
						? never
						: [N, How]
					: never
				: never
	: never

type UseTag<U, Kind, Ref extends string, Shared extends boolean> = Kind extends "drop"
	? [Extract<U, ColumnMark<Ref> | ThroughMark<Ref> | UsingMark<Ref>>] extends [never]
		? Shared extends true
			? "use"
			: never
		: "use"
	: [Extract<U, UsingMark<Ref>>] extends [never]
		? Shared extends true
			? "using"
			: [Extract<U, ThroughMark<Ref>>] extends [never]
				? never
				: "through"
		: "using"

/**
 * #432: whether the shared USING marks `M` of the column (`UsingAnyMark`) block its ALTER: there is one, and no other
 * left item of its join has the column now (`At`: the state and the column).
 */
type SharedBlocked<M, At extends readonly [unknown, string]> = [M] extends [never]
	? false
	: [StillHas<M, At[0], At[1]>] extends [never]
		? true
		: false

type StillHas<M, Db, Col extends string> = M extends {
	other: readonly [string, infer S extends string, infer T extends string]
}
	? Db extends JsqlDatabaseShape
		? JsqlDbGetColumnType<Db, S, T, Col> extends null
			? never
			: true
		: never
	: never

/** The entry of `H` whose name comes first in `O` (a schema without an order: any). Tail-recursive (#192). */
type FirstCreated<O extends readonly string[], H extends Blocker> = O extends readonly [
	infer N extends string,
	...infer R extends readonly string[],
]
	? N extends H[0]
		? Extract<H, readonly [N, ...unknown[]]>
		: FirstCreated<R, H>
	: LastOf<H>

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
 * SQLT-86: the marks of a view a change can meet (the walk, jsql-view-walk.ts, visits it only then): its uses,
 * `*schema.table` of each `*` (in `follow` or `arms`, and #431 of a `*` over a view, in `reads`) and `!schema.table`
 * of each source it lacks a name of.
 */
export type JsqlViewBreakMarks<V> =
	| (V extends { uses: infer U } ? U : never)
	| JsqlViewStarMarks<V>
	| (V extends { lacks: infer L } ? (L extends readonly [infer T extends string, unknown] ? `!${T}` : never) : never)

/** The `*schema.table` marks of {@link JsqlViewBreakMarks}. */
export type JsqlViewStarMarks<V> =
	| (V extends { arms: infer A } ? `*${ArmEntry<A> & string}` : never)
	| (V extends { view_columns: infer VC extends ViewColumns }
			? StarMark<VC[keyof VC]["follow"]> | Extract<VC[keyof VC]["reads"], StarViewRead> // #431: `*` over a view
			: never)

type StarMark<R> = R extends { star: infer T extends string } ? `*${T}` : never

/** The marks of {@link JsqlViewBreakMarks} the change `Ch` acts on. */
export type JsqlViewBreakMatch<Ch extends ViewChange> = Ch extends { kind: "rename"; old: infer O extends string }
	? ColumnMark<`${Ch["tab"]}.${O}`>
	: Ch extends { kind: "add" | "drop" }
		? `*${Ch["tab"]}` | `!${Ch["tab"]}`
		: Ch extends { kind: "dropped" }
			? ViewReadMark<Ch["tab"]> | TableMark<Ch["tab"]>
			: Ch extends { kind: "table" | "created" }
				? | ColumnMark<`${Ch["tab"]}.${string}`>
					| ThroughMark<`${Ch["tab"]}.${string}`>
					| UsingMark<`${Ch["tab"]}.${string}`>
					| UsingAnyMark<`${Ch["tab"]}.${string}`, readonly [string, string, string]>
					| UsingAnyMark<string, readonly [Ch["tab"], string, string]>
					| TableMark<Ch["tab"]>
					| ViewReadMark<Ch["tab"]>
					| `*${Ch["tab"]}`
				: never

/**
 * The view `V` after the change, as its breaks see it (the walk, jsql-view-walk.ts, calls it for a view the change
 * meets). #427: a change updates the facts a break is made of (`arms`, `gone`, `lacks`) and {@link Settled} derives
 * `broken` and `blocks` from all of them again, so no change overwrites another one's reason.
 */
export type JsqlViewBreaksChanged<V, Ch extends ViewChange> = Ch extends {
	kind: "table"
	tab: infer T extends string
	new: infer N extends string
}
	? WithSources<WithArms<WithUses<V, RenamedUses<V, T, never, N>>, RenamedArms<V, T, N>>, T, N>
	: Ch extends {
				kind: "rename"
				tab: infer T extends string
				old: infer O extends string
				new: infer N extends string
		  }
		? WithUses<V, RenamedUses<V, T, O, N>>
		: Ch extends { kind: "add" | "drop" }
			? Settled<
					V,
					V extends { arms: infer A extends readonly unknown[] }
						? WidenedArms<A, Ch["tab"], Ch["kind"]>
						: never,
					Gone<V>,
					Ch extends { kind: "add"; cols: infer DC } ? LacksAfterAdd<Lacks<V>, Ch["tab"], DC> : Lacks<V>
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

/** The other table of a shared USING mark after RENAME TO of `Tab` to `N` (the schema stays, SQLT-20). */
type RenamedOther<O, Tab extends string, N extends string> = O extends readonly [Tab, infer S extends string, string]
	? N extends `${S}.${infer T}`
		? readonly [N, S, T]
		: O
	: O

/** The uses after RENAME COLUMN `Old` of `Tab` to `N`, or with `Old` `never`, after RENAME TO `N` (`schema.table`). */
type RenamedUses<V, Tab extends string, Old extends string, N extends string> = V extends { uses: infer U }
	? [Old] extends [never]
		? U extends ColumnMark<`${Tab}.${infer C}`>
			? ColumnMark<`${N}.${C}`>
			: U extends ThroughMark<`${Tab}.${infer C}`>
				? ThroughMark<`${N}.${C}`>
				: U extends UsingMark<`${Tab}.${infer C}`>
					? UsingMark<`${N}.${C}`>
					: U extends TableMark<Tab>
						? TableMark<N>
						: U extends UsingAnyMark<infer R, infer O>
							? UsingAnyMark<R extends `${Tab}.${infer C}` ? `${N}.${C}` : R, RenamedOther<O, Tab, N>>
							: U
		: U extends ColumnMark<`${Tab}.${Old}`>
			? ColumnMark<`${Tab}.${N}`>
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

/** The names `L` still lacks after ADD COLUMN of `Tab` (`DC`: its columns after it). */
type LacksAfterAdd<L, Tab extends string, DC> = L extends readonly [Tab, infer C] ? (C extends keyof DC ? never : L) : L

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
				| (V extends { uses: infer U } ? LackedBy<UsedColumn<U, Tab>, Tab, DC> : never)
			>
		: V
	: V

/** The columns of `Tab` the uses `U` name (directly, through a view, CTE or subquery, or by USING). */
type UsedColumn<U, Tab extends string> =
	U extends ColumnMark<`${Tab}.${infer C}`>
		? C
		: U extends ThroughMark<`${Tab}.${infer C}`>
			? C
			: U extends UsingMark<`${Tab}.${infer C}`>
				? C
				: never

type LackedBy<C, Tab extends string, DC> = C extends keyof DC ? never : [Tab, C]
