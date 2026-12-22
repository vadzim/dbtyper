import type { JsqlDatabaseShape } from "./jsql-shapes.ts"
import type { DialectFact } from "./dialect.ts"
import type { Nullable, SqlTypeShape } from "./sql-type-shape.ts"
import type { InsertAfter, LastIn, ObjectOf, OmitProp, PropertyPair as Pair, ReplaceProp } from "./type-utils.ts"
import type { JsqlSchemaRelations, JsqlSchemaWithSets } from "./jsql-sets.ts"
import type { JsqlDbGetData } from "./jsql-utils.ts"
import type { WithoutName } from "./jsql-columns.ts"
import type { FoldAsciiCase } from "../lexer/sql-lexer-chars.ts"
import type { HasBases, JsqlViewSettled, ViewBase } from "./jsql-view-follow-names.ts"
import type { RewrittenText } from "./jsql-view-text.ts"
import type { ViewColumn, ViewColumnOf, ViewColumns } from "./jsql-view-lineage.ts"

/**
 * SQLT-84: SQLite keeps a view as SQL text. `ALTER TABLE … RENAME COLUMN` rewrites the text, so a column the view
 * shows by its own name (no alias, no column-list name) takes the new name, and so does an expression named by its
 * text (`upper(a)` → `upper(b)`, #408); and every prepare expands `*` / `t.*` again, so the view gains (and, SPEC-Q
 * SQLT-84 A, loses) the columns ADD / DROP COLUMN change at that place. SQLite then names the columns again
 * (jsql-view-follow-names.ts: a name taken twice gets `:1`). A view of such a dialect (`viewsFollowTables`) keeps,
 * per such column, its `follow` (in its {@link ViewColumn}): `schema.table.column` (a bare reference), a
 * {@link StarRef} (the `schema.table` its `*` expands; through a view's, a CTE's or a subquery's `*`, what that column
 * follows there) or an {@link ExprRef}. Columns that follow nothing, and every PostgreSQL column, have `null`, so a
 * PostgreSQL view's names and column set stay as at CREATE VIEW. `Change`: what happened to the table `tab` (`schema.table`) the views follow.
 */
type Change =
	| { kind: "rename"; tab: string; old: string; new: string; spelling: string; quoted: boolean }
	| { kind: "add"; tab: string; col: string; type: SqlTypeShape; spelling: string }
	| { kind: "drop"; tab: string; col: string }
	| { kind: "table"; tab: string; new: string; spelling: string }

/** A follow ref of a `*` column (an alias, so the stored object keeps nothing of the walk, #192). */
export type StarRef<Tab, N> = { star: Tab; nullable: N }

/**
 * #408: a column named by its expression's text; `Refs`: the table columns (`schema.table.column`) it names, those
 * it names inside a subquery marked {@link SubRef} (#423), with `~schema.table.` for each table a subquery reads;
 * `Quals`: `[qualifier, schema.table]` of the qualified ones outside the subqueries.
 */
export type ExprRef<Refs, Quals> = { expr: Refs; quals: Quals }

/** #423: the mark of a ref an expression's subquery names (`~schema.table.column`). */
export type SubRef = "~"

/** A ref of the table column (or with `C` `""`, of the table) either outside or inside a subquery. */
type AnyRef<Tab extends string, C extends string> = `${"" | SubRef}${Tab}.${C}`

/**
 * SQLT-84: views show `Old` of `schema.table` `Tab` as `New` (`Spelling`: as written, SQLite; `Quoted`: the new name
 * was written quoted, so a rewritten expression quotes it) after RENAME COLUMN.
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
 * SQLT-84: after RENAME TABLE `Tab` to `New` (both `schema.table`; `Spelling`: the new name as written, which a
 * rewritten expression shows) the views follow the new name.
 */
export type JsqlDbViewsRenameTable<
	Db extends JsqlDatabaseShape,
	Tab extends string,
	New extends string,
	Spelling extends string = New,
> = ViewsChanged<Db, { kind: "table"; tab: Tab; new: New; spelling: Spelling }>

/**
 * Whether the follow ref `R` is one the change can act on: ADD / DROP COLUMN only a `*` over the table, RENAME COLUMN
 * that, the bare references of the column and the expressions that name it, RENAME TABLE every ref of the table. The
 * guard keeps the walk off the views a change cannot reach: a long SQLite chain whose views name their columns must
 * not walk on every ADD (TS2589, #404).
 */
type Touches<R, Ch extends Change> = R extends { star: Ch["tab"] }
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

/** The follow refs of every view (one walk; never in a chain whose views do not follow their tables). */
type AnyFollows<Db extends JsqlDatabaseShape> = {
	[S in keyof Db["schemas"]]: JsqlSchemaRelations<Db["schemas"][S]> extends infer Data
		? Data extends { kind: "view"; view_columns: infer VC extends ViewColumns }
			? VC[keyof VC]["follow"]
			: never
		: never
}[keyof Db["schemas"]]

type ViewsChanged<Db extends JsqlDatabaseShape, Ch extends Change> =
	DialectFact<Db, "viewsFollowTables"> extends true
		? [Touches<AnyFollows<Db>, Ch>] extends [never]
			? Db
			: ReplaceProp<Db, "schemas", ChangedSchemas<Db["schemas"], Ch>> extends infer R extends JsqlDatabaseShape
				? R
				: Db
		: Db

/**
 * #192: every object of the new state is built from `[key, value]` pairs (`ObjectOf`) or by an alias of its parts
 * ({@link StarRef}); a mapped or literal object type here would keep the earlier state alive, and a long chain of
 * ALTERs over a `*` view would hit TS2589.
 */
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
		Sets[T] extends { kind: "view"; view_columns: infer VC extends ViewColumns }
			? [Touches<VC[keyof VC]["follow"], Ch>] extends [never]
				? Sets[T]
				: ViewChanged<Sets[T], VC, Ch>
			: Sets[T],
	]
}[keyof Sets] extends infer E extends Pair
	? JsqlSchemaWithSets<Schema, ObjectOf<E>>
	: never

/** `VC`: the view's {@link ViewColumn}s. */
type ViewChanged<V, VC extends ViewColumns, Ch extends Change> = V extends { order: infer O extends readonly string[] }
	? Ch extends Extract<Change, { kind: "rename" }>
		? RenamedView<V, VC, O, Ch>
		: Ch extends Extract<Change, { kind: "add" }>
			? AddedView<V, VC, O, Ch, StarKeys<VC, Ch["tab"]>>
			: Ch extends Extract<Change, { kind: "drop" }>
				? DroppedView<V, VC, O, Ch>
				: Ch extends { kind: "table"; new: infer N extends string; spelling: infer Sp extends string }
					? RetabledView<V, VC, O, Ch["tab"], N, Sp>
					: V
	: V

/** The keys of the view columns `VC` a `*` over `Tab` gives. */
export type StarKeys<VC extends ViewColumns, Tab extends string> = {
	[K in keyof VC]-?: VC[K]["follow"] extends { star: Tab } ? K : never
}[keyof VC]

/** The new name as SQLite writes it in the view (its spelling, else the name). */
type Written<Ch extends Extract<Change, { kind: "rename" }>> = [Ch["spelling"]] extends [never]
	? Ch["new"]
	: Ch["spelling"]

/**
 * RENAME COLUMN: the columns named `old` that show it (by reference or `*`) take the new name, the expressions that
 * name it are rewritten ({@link RewrittenText}; when another table the expression names has a column `old` too, only
 * `table.old` is), then the view is named again.
 */
type RenamedView<
	V,
	VC extends ViewColumns,
	O extends readonly string[],
	Ch extends Extract<Change, { kind: "rename" }>,
> = {
	[K in keyof VC]-?: [
		K,
		VC[K]["follow"] extends `${Ch["tab"]}.${Ch["old"]}` | { star: Ch["tab"] }
			? FoldAsciiCase<ViewBase<V, K> & string> extends Ch["old"]
				? Written<Ch>
				: never
			: VC[K]["follow"] extends { expr: infer E }
				? [Extract<E, AnyRef<Ch["tab"], Ch["old"]>>] extends [never]
					? never
					: RewrittenText<
							ViewBase<V, K> & string,
							{
								kind: "column"
								old: Ch["old"]
								out: Written<Ch>
								quoted: Ch["quoted"]
								qual: [
									Exclude<Extract<E, `${string}.${Ch["old"]}`>, AnyRef<Ch["tab"], Ch["old"]>>,
								] extends [never]
									? string
									: QualifiersOf<VC[K]["follow"], Ch["tab"]>
								tn: TableName<Ch["tab"]>
								has: TablesWith<E, Ch["old"]>
								top: `${Ch["tab"]}.${Ch["old"]}` extends E ? true : false
							}
						>
				: never,
	]
}[keyof VC] extends infer E extends Pair
	? Exclude<E, readonly [unknown, never]> extends infer Hit extends Pair
		? [Hit] extends [never]
			? V
			: JsqlViewSettled<
					ReplaceProp<
						V,
						"view_columns",
						ObjectOf<
							{ [K in keyof VC]-?: [K, WithFollow<VC[K], RenamedRef<VC[K]["follow"], Ch>>] }[keyof VC]
						>
					>,
					O,
					Hit
				>
		: V
	: V

/** The tables (their names) whose column `C` the refs `E` name. */
type TablesWith<E, C extends string> = E extends `${string}.${infer T}.${C}` ? T : never

/** The view column `X` with the follow ref `F`. */
type WithFollow<X, F> = X extends ViewColumn<infer R, unknown, infer B> ? ViewColumnOf<R, F, B> : X

type RenamedRef<R, Ch extends Extract<Change, { kind: "rename" }>> = R extends `${Ch["tab"]}.${Ch["old"]}`
	? `${Ch["tab"]}.${Ch["new"]}`
	: R extends { expr: infer E; quals: infer Q }
		? ExprRef<
				E extends `${infer P extends "" | SubRef}${Ch["tab"]}.${Ch["old"]}` ? `${P}${Ch["tab"]}.${Ch["new"]}` : E,
				Q
			>
		: R

/** The names that qualify the table `Tab` in an expression. */
type QualifiersOf<R, Tab> = R extends { quals: infer Q } ? (Q extends readonly [infer N, Tab] ? N : never) : never

/** The table's name in `schema.table`. */
type TableName<Tab extends string> = Tab extends `${string}.${infer T}` ? T : Tab

/** The key the added column has until the view is named again (no column key holds a NUL). */
type AddedKey<Col extends string> = `\u0000${Col}`

/**
 * ADD COLUMN: the `*` columns `Hits` of the table gain `Ch["col"]` after the last of them (in `order`): under its own
 * key, or, when its name is taken or the view has a `:n` name, under {@link AddedKey} until the view is named again.
 */
type AddedView<
	V,
	VC extends ViewColumns,
	O extends readonly string[],
	Ch extends Extract<Change, { kind: "add" }>,
	Hits,
> = [Hits] extends [never]
	? V
	: V extends { columns: infer C }
		? LastIn<O, Hits> extends infer Last extends keyof VC & string
			? VC[Last]["follow"] extends { nullable: infer N extends boolean }
				? (
						HasBases<VC> extends true
							? AddedKey<Ch["col"]>
							: Ch["col"] extends keyof C
								? AddedKey<Ch["col"]>
								: Ch["col"]
					) extends infer Key extends string
					? InsertAfter<O, Last, Key> extends infer O2 extends readonly string[]
						? ReplaceProp<
								ReplaceProp<
									ReplaceProp<
										V,
										"columns",
										ReplaceProp<C, Key, N extends true ? Nullable<Ch["type"]> : Ch["type"]>
									>,
									"order",
									O2
								>,
								"view_columns",
								ReplaceProp<VC, Key, ViewColumnOf<`${Ch["tab"]}.${Ch["col"]}`, StarRef<Ch["tab"], N>>>
							> extends infer V2
							? Key extends Ch["col"]
								? [Ch["spelling"]] extends [never]
									? V2
									: ReplaceProp<
											V2,
											"spelled",
											V extends { spelled: infer S }
												? ReplaceProp<S, Key, Ch["spelling"]>
												: ObjectOf<[Key, Ch["spelling"]]>
										>
								: JsqlViewSettled<
										V2,
										O2,
										[Key, [Ch["spelling"]] extends [never] ? Ch["col"] : Ch["spelling"]]
									>
							: V
						: V
					: V
				: V
			: V
		: V

/** DROP COLUMN: the view without the `*` column `col` of the table, named again. */
type DroppedView<
	V,
	VC extends ViewColumns,
	O extends readonly string[],
	Ch extends Extract<Change, { kind: "drop" }>,
> = {
	[K in StarKeys<VC, Ch["tab"]>]-?: FoldAsciiCase<ViewBase<V, K> & string> extends Ch["col"] ? K : never
}[StarKeys<VC, Ch["tab"]>] extends infer K extends string
	? [K] extends [never]
		? V
		: V extends { columns: infer C }
			? WithoutName<O, K> extends infer O2 extends readonly string[]
				? JsqlViewSettled<
						WithoutSpelled<
							ReplaceProp<
								ReplaceProp<ReplaceProp<V, "columns", OmitProp<C, K>>, "order", O2>,
								"view_columns",
								OmitProp<VC, K>
							>,
							K
						>,
						O2,
						never
					>
				: V
			: V
	: V

type WithoutSpelled<V, K extends string> = V extends { spelled: infer S }
	? K extends keyof S
		? ReplaceProp<V, "spelled", OmitProp<S, K>>
		: V
	: V

/** RENAME TABLE: the refs follow the new name; an expression that qualifies a column by the table is rewritten. */
type RetabledView<
	V,
	VC extends ViewColumns,
	O extends readonly string[],
	Tab extends string,
	New extends string,
	Spelling extends string,
> =
	ReplaceProp<
		V,
		"view_columns",
		ObjectOf<{ [K in keyof VC]-?: [K, WithFollow<VC[K], RetabledRef<VC[K]["follow"], Tab, New>>] }[keyof VC]>
	> extends infer V2
		? {
				[K in keyof VC]-?: VC[K]["follow"] extends { expr: infer E }
					? [Extract<E, AnyRef<Tab, string>>] extends [never]
						? never
						: [
								K,
								RewrittenText<
									ViewBase<V, K> & string,
									{ kind: "table"; old: TableName<Tab>; out: Spelling }
								>,
							]
					: never
			}[keyof VC] extends infer Hit extends Pair
			? [Hit] extends [never]
				? V2
				: JsqlViewSettled<V2, O, Hit>
			: V2
		: V

type RetabledRef<R, Tab extends string, New extends string> = R extends `${Tab}.${infer C}`
	? `${New}.${C}`
	: R extends { star: Tab; nullable: infer N }
		? StarRef<New, N>
		: R extends { expr: infer E; quals: infer Q }
			? ExprRef<
					E extends `${infer P extends "" | SubRef}${Tab}.${infer C}` ? `${P}${New}.${C}` : E,
					Q extends readonly [infer N, Tab] ? readonly [N, New] : Q
				>
			: R
