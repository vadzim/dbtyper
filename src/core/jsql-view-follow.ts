import type { JsqlDatabaseShape } from "./jsql-shapes.ts"
import type { DialectFact } from "./dialect.ts"
import type { Nullable, SqlTypeShape } from "./sql-type-shape.ts"
import type { OmitProp, ReplaceProp } from "./type-utils.ts"
import type { JsqlSchemaRelations, JsqlSchemaWithSets } from "./jsql-sets.ts"
import type { JsqlDbGetData } from "./jsql-utils.ts"
import type { RenameName, WithoutName } from "./jsql-columns.ts"

/**
 * SQLT-84: SQLite keeps a view as SQL text. `ALTER TABLE … RENAME COLUMN` rewrites the text, so a column the view
 * shows by its own name (no alias, no column-list name) takes the new name; and every prepare expands `*` / `t.*`
 * again, so the view gains (and, SPEC-Q SQLT-84 A, loses) the columns ADD / DROP COLUMN change at that place. A view
 * of such a dialect (`viewsFollowTables`) keeps `follow`: per such column, `schema.table.column` (a bare reference)
 * or the `schema.table` its `*` expands (`nullable`: the optional side of an outer join; through a view's `*`, what
 * that view's column follows). Columns that follow nothing are left out; a PostgreSQL view has no `follow`, so its
 * names and column set stay as at CREATE VIEW. Not followed: a `*` over a CTE, a subquery or a set operation.
 * `Change`: what happened to the table `tab` (`schema.table`) the views follow.
 */
type Change =
	| { kind: "rename"; tab: string; old: string; new: string; spelling: string }
	| { kind: "add"; tab: string; col: string; type: SqlTypeShape; spelling: string }
	| { kind: "drop"; tab: string; col: string }
	| { kind: "table"; tab: string; new: string }

/** SQLT-84: views show `Old` of `schema.table` `Tab` as `New` (`Spelling`: as written, SQLite) after RENAME COLUMN. */
export type JsqlDbViewsRenameColumn<
	Db extends JsqlDatabaseShape,
	Tab extends string,
	Old extends string,
	New extends string,
	Spelling extends string,
> = ViewsChanged<Db, { kind: "rename"; tab: Tab; old: Old; new: New; spelling: Spelling }>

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

/** SQLT-84: after RENAME TABLE `Tab` to `New` (both `schema.table`) the views follow the new name. */
export type JsqlDbViewsRenameTable<Db extends JsqlDatabaseShape, Tab extends string, New extends string> = ViewsChanged<
	Db,
	{ kind: "table"; tab: Tab; new: New }
>

/** What a view follows of `Tab`: its star, or a bare reference of one of its columns. */
type Touches<Tab extends string> = { star: Tab } | `${Tab}.${string}`

/** The follow refs of every view (one walk; never in a chain whose views do not follow their tables). */
type AnyFollows<Db extends JsqlDatabaseShape> = {
	[S in keyof Db["schemas"]]: JsqlSchemaRelations<Db["schemas"][S]> extends infer Data
		? Data extends { kind: "view"; follow: infer F }
			? F[keyof F]
			: never
		: never
}[keyof Db["schemas"]]

type ViewsChanged<Db extends JsqlDatabaseShape, Ch extends Change> =
	DialectFact<Db, "viewsFollowTables"> extends true
		? [Extract<AnyFollows<Db>, Touches<Ch["tab"]>>] extends [never]
			? Db
			: ReplaceProp<
						Db,
						"schemas",
						{
							[S in keyof Db["schemas"]]: Db["schemas"][S] extends { sets: infer Sets }
								? JsqlSchemaWithSets<
										Db["schemas"][S],
										{
											[T in keyof Sets]: Sets[T] extends { follow: infer F }
												? ViewChanged<Sets[T], F, Ch>
												: Sets[T]
										}
									>
								: Db["schemas"][S]
						}
				  > extends infer R extends JsqlDatabaseShape
				? R
				: Db
		: Db

type ViewChanged<V, F, Ch extends Change> =
	Ch extends Extract<Change, { kind: "rename" }>
		? RenamedView<
				V,
				F,
				Ch,
				Extract<
					{
						[K in keyof F]: F[K] extends `${Ch["tab"]}.${Ch["old"]}` | { star: Ch["tab"] } ? K : never
					}[keyof F],
					Ch["old"]
				>
			>
		: Ch extends Extract<Change, { kind: "add" }>
			? AddedView<V, F, Ch, { [K in keyof F]: F[K] extends { star: Ch["tab"] } ? K : never }[keyof F]>
			: Ch extends { kind: "drop" }
				? F extends { [K in Ch["col"]]: { star: Ch["tab"] } }
					? Without<V, F, Ch["col"]>
					: V
				: Ch extends { kind: "table"; new: infer N extends string }
					? ReplaceProp<V, "follow", { [K in keyof F]: RetabledRef<F[K], Ch["tab"], N> }>
					: V

type RetabledRef<R, Tab extends string, New extends string> = R extends `${Tab}.${infer C}`
	? `${New}.${C}`
	: R extends { star: Tab; nullable: infer N }
		? { star: New; nullable: N }
		: R

/**
 * The column `K` (the old name, shown by its own name) renamed to `Ch["new"]`: in `columns`, `order`, `spelled`,
 * `lineage` (whose reads JsqlDbRenameViewLineage already renamed) and `follow`. A view that already has a column of the
 * new name stays as it is (SQLite would show `nm:1`).
 */
type RenamedView<V, F, Ch extends Extract<Change, { kind: "rename" }>, K> = [K] extends [never]
	? V
	: V extends { columns: infer C; order: infer O extends readonly string[]; lineage: infer L }
		? Ch["new"] extends keyof C
			? V
			: K extends keyof C & keyof F & keyof L & string
				? WithSpelled<
						ReplaceProp<
							ReplaceProp<
								ReplaceProp<
									ReplaceProp<V, "columns", ReplaceProp<OmitProp<C, K>, Ch["new"], C[K]>>,
									"order",
									RenameName<O, K, Ch["new"]>
								>,
								"lineage",
								ReplaceProp<OmitProp<L, K>, Ch["new"], L[K]>
							>,
							"follow",
							ReplaceProp<
								OmitProp<F, K>,
								Ch["new"],
								F[K] extends string ? `${Ch["tab"]}.${Ch["new"]}` : F[K]
							>
						>,
						K,
						Ch["new"],
						Ch["spelling"]
					>
				: V
		: V

/** The view's `spelled` without `Old`, with `New` spelled `Spelling` (`never`: as its key); none kept stays none. */
type WithSpelled<V, Old extends string, New extends string, Spelling extends string> = V extends { spelled: infer S }
	? ReplaceProp<
			V,
			"spelled",
			[Spelling] extends [never] ? OmitProp<S, Old> : ReplaceProp<OmitProp<S, Old>, New, Spelling>
		>
	: [Spelling] extends [never]
		? V
		: ReplaceProp<V, "spelled", { [P in New]: Spelling }>

/** The `*` columns `Hits` of the table gain `Ch["col"]` after the last of them (in `order`). */
type AddedView<V, F, Ch extends Extract<Change, { kind: "add" }>, Hits> = [Hits] extends [never]
	? V
	: V extends { columns: infer C; order: infer O extends readonly string[]; lineage: infer L }
		? Ch["col"] extends keyof C
			? V // SQLite would show `col:1`
			: LastIn<O, Hits> extends infer Last extends keyof F & string
				? F[Last] extends { nullable: infer N extends boolean }
					? WithSpelled<
							ReplaceProp<
								ReplaceProp<
									ReplaceProp<
										ReplaceProp<
											V,
											"columns",
											ReplaceProp<
												C,
												Ch["col"],
												N extends true ? Nullable<Ch["type"]> : Ch["type"]
											>
										>,
										"order",
										InsertAfter<O, Last, Ch["col"]>
									>,
									"lineage",
									ReplaceProp<L, Ch["col"], `${Ch["tab"]}.${Ch["col"]}`>
								>,
								"follow",
								ReplaceProp<F, Ch["col"], { star: Ch["tab"]; nullable: N }>
							>,
							never,
							Ch["col"],
							Ch["spelling"]
						>
					: V
				: V
		: V

/** The view without its column `K`. */
type Without<V, F, K extends string> = V extends {
	columns: infer C
	order: infer O extends readonly string[]
	lineage: infer L
}
	? WithSpelled<
			ReplaceProp<
				ReplaceProp<
					ReplaceProp<ReplaceProp<V, "columns", OmitProp<C, K>>, "order", WithoutName<O, K>>,
					"lineage",
					OmitProp<L, K>
				>,
				"follow",
				OmitProp<F, K>
			>,
			K,
			K,
			never
		>
	: V

/** The last name of `Names` in `Hits`. Tail-recursive (#192). */
type LastIn<Names extends readonly string[], Hits, Last = never> = Names extends readonly [
	infer H extends string,
	...infer R extends readonly string[],
]
	? LastIn<R, Hits, H extends Hits ? H : Last>
	: Last

/** `Names` with `Name` inserted after `After`. Tail-recursive (#192). */
type InsertAfter<
	Names extends readonly string[],
	After extends string,
	Name extends string,
	Acc extends readonly string[] = [],
> = Names extends readonly [infer H extends string, ...infer R extends readonly string[]]
	? InsertAfter<R, After, Name, H extends After ? [...Acc, H, Name] : [...Acc, H]>
	: Acc
