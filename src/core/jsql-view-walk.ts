import type { AsDb, JsqlDatabaseShape } from "./jsql-shapes.ts"
import type { DialectFact } from "./dialect.ts"
import type { SqlTypeShape } from "./sql-type-shape.ts"
import type { ObjectOf, PropertyPair as Pair, ReplaceProp } from "./type-utils.ts"
import type { JsqlSchemaRelations, JsqlSchemaWithSets } from "./jsql-sets.ts"
import type { JsqlDbGetData } from "./jsql-utils.ts"
import type { AnyRef, UntrackedRead, ViewColumns, ViewLineageRenamed, ViewWidened } from "./jsql-view-lineage.ts"
import type { FollowChange, ViewChanged } from "./jsql-view-follow.ts"

/**
 * #424: one walk over the views for every change a view takes from its tables. A view keeps per column what it reads
 * (SCHEMA-17, its lineage) and what it follows (SQLT-84); a change is one record, and the walk visits each view once
 * and applies both: RENAME COLUMN and RENAME TO rename the lineage (every dialect) and the follow refs (SQLite), ADD and
 * DROP COLUMN re-expand SQLite's `*`, `widen` (DROP NOT NULL, a replaced view) makes the reading columns nullable.
 */
type ViewChange = FollowChange | { kind: "widen"; match: string }

/**
 * SQLT-84, SCHEMA-17: views show `Old` of `schema.table` `Tab` as `New` (`Spelling`: as written, SQLite; `Quoted`:
 * the new name was written quoted, so a rewritten expression quotes it) after RENAME COLUMN, and their lineage reads
 * the new name, so a later DROP NOT NULL still finds them.
 */
export type JsqlDbViewsRenameColumn<
	Db extends JsqlDatabaseShape,
	Tab extends string,
	Old extends string,
	New extends string,
	Spelling extends string,
	Quoted extends boolean = false,
> = ViewsChanged<Db, { kind: "rename"; tab: Tab; old: Old; new: New; spelling: Spelling; quoted: Quoted }>

/** SQLT-84: the `*` views of `schema.table` `Tab` (as it is after the ADD) gain its column `Col`. */
export type JsqlDbViewsAddColumn<
	Db extends JsqlDatabaseShape,
	Sch extends string,
	Tab extends string,
	Col extends string,
> =
	JsqlDbGetData<Db, Sch, Tab> extends { columns: infer C extends Record<string, SqlTypeShape> }
		? Col extends keyof C
			? ViewsChanged<
					Db,
					{
						kind: "add"
						tab: `${Sch}.${Tab}`
						col: Col
						type: C[Col]
						spelling: JsqlDbGetData<Db, Sch, Tab> extends { spelled: infer S }
							? Col extends keyof S
								? S[Col] & string
								: never
							: never
					}
				>
			: Db
		: Db

/** SPEC-Q SQLT-84 (A): the `*` views of `Tab` (`schema.table`) lose its dropped column `Col`. */
export type JsqlDbViewsDropColumn<Db extends JsqlDatabaseShape, Tab extends string, Col extends string> = ViewsChanged<
	Db,
	{ kind: "drop"; tab: Tab; col: Col }
>

/**
 * SQLT-84, SCHEMA-17: after RENAME TABLE `Tab` to `New` (both `schema.table`; `Spelling`: the new name as written,
 * which a rewritten expression shows) the views follow and read the new name.
 */
export type JsqlDbViewsRenameTable<
	Db extends JsqlDatabaseShape,
	Tab extends string,
	New extends string,
	Spelling extends string = New,
> = ViewsChanged<Db, { kind: "table"; tab: Tab; new: New; spelling: Spelling }>

/**
 * SCHEMA-17, #315: the view columns that read `Refs` are nullable: after `ALTER COLUMN … DROP NOT NULL` of
 * `schema.table.column` (with `Untracked`, untracked reads too), or when a view `schema.view` that other views read is
 * replaced (`schema.view.${string}`: the views now read whatever the new one reads).
 */
export type JsqlDbWidenViews<
	Db extends JsqlDatabaseShape,
	Refs extends string,
	Untracked extends boolean = true,
> = ViewsChanged<Db, { kind: "widen"; match: Refs | (Untracked extends true ? UntrackedRead : never) }>

/** The lineage reads the change renames (`never`: it renames none). */
type LineageMatch<Ch extends ViewChange> = Ch extends { kind: "rename"; old: infer O extends string }
	? `${Ch["tab"]}.${O}`
	: Ch extends { kind: "table" }
		? `${Ch["tab"]}.${string}`
		: Ch extends { kind: "widen"; match: infer M extends string }
			? M
			: never

/**
 * Whether the follow ref `R` is one the change can act on: ADD / DROP COLUMN only a `*` over the table, RENAME COLUMN
 * that, the bare references of the column and the expressions that name it, RENAME TABLE every ref of the table. The
 * guard keeps the walk off the views a change cannot reach: a long SQLite chain whose views name their columns must
 * not walk on every ADD (TS2589, #404).
 */
type Touches<R, Ch extends FollowChange> = R extends { star: Ch["tab"] }
	? true
	: Ch extends { kind: "rename"; old: infer O extends string }
		? R extends `${Ch["tab"]}.${O}`
			? true
			: R extends { expr: infer E }
				? [Extract<E, AnyRef<Ch["tab"], O>>] extends [never]
					? never
					: true
				: never
		: Ch extends { kind: "table" }
			? R extends `${Ch["tab"]}.${string}`
				? true
				: R extends { expr: infer E }
					? [Extract<E, AnyRef<Ch["tab"], string>>] extends [never]
						? never
						: true
					: never
			: never

/** What of the relation `Data` the change acts on (`never`: nothing). A view without `view_columns` reads untracked. */
type Hits<Data, Ch extends ViewChange> = Data extends { kind: "view" }
	? Data extends { view_columns: infer VC extends ViewColumns }
		? | (Ch extends FollowChange ? Touches<VC[keyof VC]["follow"], Ch> : never)
			| Extract<VC[keyof VC]["reads"], LineageMatch<Ch>>
		: Extract<UntrackedRead, LineageMatch<Ch>>
	: never

/** What the change acts on in any view (one pass; `never` leaves the state as it is). */
type AnyHits<Db extends JsqlDatabaseShape, Ch extends ViewChange> = {
	[S in keyof Db["schemas"]]: JsqlSchemaRelations<Db["schemas"][S]> extends infer Data ? Hits<Data, Ch> : never
}[keyof Db["schemas"]]

type ViewsChanged<Db extends JsqlDatabaseShape, Ch extends ViewChange> = [AnyHits<Db, Ch>] extends [never]
	? Db
	: AsDb<ReplaceProp<Db, "schemas", ChangedSchemas<Db["schemas"], Ch, DialectFact<Db, "viewsFollowTables">>>, Db>

/**
 * #192: every object of the new state is built from `[key, value]` pairs (`ObjectOf`); a mapped or literal object
 * type here would keep the earlier state alive, and a long chain of ALTERs over a `*` view would hit TS2589.
 * `Follows`: the dialect's views follow their tables (SQLite).
 */
type ChangedSchemas<Schemas, Ch extends ViewChange, Follows> = {
	[S in keyof Schemas]-?: [
		S,
		Schemas[S] extends { sets: infer Sets }
			? {
					[T in keyof Sets]-?: [
						T,
						[Hits<Sets[T], Ch>] extends [never] ? Sets[T] : ViewApplied<Sets[T], Ch, Follows>,
					]
				}[keyof Sets] extends infer E extends Pair
				? JsqlSchemaWithSets<Schemas[S], ObjectOf<E>>
				: Schemas[S]
			: Schemas[S],
	]
}[keyof Schemas] extends infer E extends Pair
	? ObjectOf<E>
	: never

/** The view `V` after the change: its lineage first, then (SQLite) what it follows. */
type ViewApplied<V, Ch extends ViewChange, Follows> = Ch extends { kind: "widen"; match: infer M extends string }
	? ViewWidened<V, M>
	: Ch extends FollowChange
		? LineageRenamed<V, Ch> extends infer V1
			? Follows extends true
				? V1 extends { view_columns: infer VC extends ViewColumns }
					? [Touches<VC[keyof VC]["follow"], Ch>] extends [never]
						? V1
						: ViewChanged<V1, Ch>
					: V1
				: V1
			: V
		: V

/** The view with its lineage renamed, when it reads what the change renames. */
type LineageRenamed<V, Ch extends FollowChange> = V extends { view_columns: infer VC extends ViewColumns }
	? [Extract<VC[keyof VC]["reads"], LineageMatch<Ch>>] extends [never]
		? V
		: LineageRenamedAt<V, Ch>
	: V

type LineageRenamedAt<V, Ch extends FollowChange> = Ch extends { kind: "rename"; old: infer O extends string }
	? ViewLineageRenamed<V, `${Ch["tab"]}.${O}`, `${Ch["tab"]}.${Ch["new"]}`, false>
	: Ch extends { kind: "table"; new: infer N extends string }
		? ViewLineageRenamed<V, Ch["tab"], N, true>
		: V
