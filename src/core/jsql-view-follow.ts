import type { Nullable, SqlTypeShape } from "./sql-type-shape.ts"
import type { InsertAfter, LastIn, ObjectOf, OmitProp, PropertyPair as Pair, ReplaceProp } from "./type-utils.ts"
import type { WithoutName } from "./jsql-columns.ts"
import type { FoldAsciiCase } from "../lexer/sql-lexer-chars.ts"
import type { HasBases, JsqlViewSettled, ViewBase, ViewFullOrder } from "./jsql-view-follow-names.ts"
import type { RewrittenText } from "./jsql-view-text.ts"
import type { AnyRef, ExprRef, StarRef, SubRef, ViewColumn, ViewColumnOf, ViewColumns } from "./jsql-view-lineage.ts"

/**
 * SQLT-84: SQLite keeps a view as SQL text. `ALTER TABLE … RENAME COLUMN` rewrites the text, so a column the view
 * shows by its own name (no alias, no column-list name) takes the new name, and so does an expression named by its
 * text (`upper(a)` → `upper(b)`, #408); and every prepare expands `*` / `t.*` again, so the view gains (and, SPEC-Q
 * SQLT-84 A, loses) the columns ADD / DROP COLUMN change at that place. SQLite then names the columns again
 * (jsql-view-follow-names.ts: a name taken twice gets `:1`). A view of such a dialect (`viewsFollowTables`) keeps,
 * per such column, its `follow` (in its {@link ViewColumn}): `schema.table.column` (a bare reference), a
 * {@link StarRef} (the `schema.table` its `*` expands; through a view's, a CTE's or a subquery's `*`, what that column
 * follows there) or an {@link ExprRef}. Columns that follow nothing, and every PostgreSQL column, have `null`, so a
 * PostgreSQL view's names and column set stay as at CREATE VIEW. `FollowChange`: what happened to the table `tab`
 * (`schema.table`) the views follow; the walk over the views that applies it is jsql-view-walk.ts.
 */
export type FollowChange =
	| { kind: "rename"; tab: string; old: string; new: string; spelling: string; quoted: boolean }
	| { kind: "add"; tab: string; col: string; type: SqlTypeShape; spelling: string }
	| { kind: "drop"; tab: string; col: string }
	| { kind: "table"; tab: string; new: string; spelling: string }

/** The view `V` after the change (SQLite). */
export type ViewChanged<V, Ch extends FollowChange> = V extends {
	order: infer O extends readonly string[]
	view_columns: infer VC extends ViewColumns
}
	? Ch extends Extract<FollowChange, { kind: "rename" }>
		? RenamedView<V, VC, O, Ch>
		: Ch extends Extract<FollowChange, { kind: "add" }>
			? AddedView<V, VC, O, Ch, StarKeys<VC, Ch["tab"]>>
			: Ch extends Extract<FollowChange, { kind: "drop" }>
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
type Written<Ch extends Extract<FollowChange, { kind: "rename" }>> = [Ch["spelling"]] extends [never]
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
	Ch extends Extract<FollowChange, { kind: "rename" }>,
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

type RenamedRef<R, Ch extends Extract<FollowChange, { kind: "rename" }>> = R extends `${Ch["tab"]}.${Ch["old"]}`
	? `${Ch["tab"]}.${Ch["new"]}`
	: R extends { expr: infer E; quals: infer Q }
		? ExprRef<
				E extends `${infer P extends "" | SubRef}${Ch["tab"]}.${Ch["old"]}`
					? `${P}${Ch["tab"]}.${Ch["new"]}`
					: E,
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
 * ADD COLUMN: the `*` columns `Hits` of the table gain `Ch["col"]` after the last of them (in the full order, a column
 * SQLite left out included, #425): under its own key, or, when its name is taken or the view has a `:n` name, under
 * {@link AddedKey} until the view is named again. `ReplaceProp` and not one rebuild from pairs: its instantiations are
 * shared, and the rebuild cost a third more per ADD over a chain of `*` views (#429, measured on the #404 chain).
 */
type AddedView<
	V,
	VC extends ViewColumns,
	O extends readonly string[],
	Ch extends Extract<FollowChange, { kind: "add" }>,
	Hits,
> = [Hits] extends [never]
	? V
	: V extends { columns: infer C }
		? LastIn<ViewFullOrder<V, O>, Hits> extends infer Last extends keyof VC & string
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
							> extends infer V1
							? (
									V extends { order_all: infer A extends readonly string[] }
										? ReplaceProp<V1, "order_all", InsertAfter<A, Last, Key>>
										: V1
								) extends infer V2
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
		: V

/** DROP COLUMN: the view without the `*` column `col` of the table (shown or left out), named again. */
type DroppedView<
	V,
	VC extends ViewColumns,
	O extends readonly string[],
	Ch extends Extract<FollowChange, { kind: "drop" }>,
> = {
	[K in StarKeys<VC, Ch["tab"]>]-?: FoldAsciiCase<ViewBase<V, K> & string> extends Ch["col"] ? K : never
}[StarKeys<VC, Ch["tab"]>] extends infer K extends string
	? [K] extends [never]
		? V
		: V extends { columns: infer C }
			? WithoutName<O, K> extends infer O2 extends readonly string[]
				? { [P in keyof V]-?: [P, V[P]] }[keyof V] extends infer Own extends Pair
					? JsqlViewSettled<
							ObjectOf<
								| Exclude<Own, readonly [DropFields, unknown]>
								| ["columns", OmitProp<C, K>]
								| ["order", O2]
								| ["view_columns", OmitProp<VC, K>]
								| Without<V, "spelled", K>
								| Without<V, "left_out", K>
								| (V extends { order_all: infer A extends readonly string[] }
										? ["order_all", WithoutName<A, K>]
										: never)
							>,
							O2,
							never
						>
					: V
				: V
			: V
	: V

type DropFields = "columns" | "order" | "view_columns" | "order_all" | "spelled" | "left_out"

/** The field `F` of `V` without the keys `K` (`never`: `V` has no `F`). */
type Without<V, F extends string, K extends string> = V extends { [P in F]: infer S } ? [F, OmitProp<S, K>] : never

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
