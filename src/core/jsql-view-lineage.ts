import type { SqlTypeOf, SqlTypeShape } from "./sql-type-shape.ts"
import type { ObjectOf, PropertyPair as Pair, ReplaceProp } from "./type-utils.ts"

/**
 * SCHEMA-17, #315: a view is evaluated against its tables as they are now. Each view keeps, per column, its `reads`
 * (its lineage): the base columns its expression reads (`schema.table.column`, a union; a view read gives that view's
 * own lineage, so views over views hold base columns only), or {@link UntrackedRead} where a read is not followed
 * column by column (a CTE, a subquery in FROM, a set operation, a FROM function).
 */
export type UntrackedRead = "?"

/**
 * SQLT-86, #431: two reads a SQLite view's column keeps besides its lineage, for when a source it reads is created
 * again (src/core/jsql-view-reexpand.ts; no lineage match meets them, as they hold no column): `*schema.view`, the
 * column comes by a `*` over that view, which SQLite expands again; `?schema.name`, the column comes from that source
 * on the optional side of an outer join, so its new type stays nullable.
 */
export type StarViewRead<V extends string = string> = `*${V}`

/** #431: see {@link StarViewRead}. */
export type OptionalRead<T extends string = string> = `?${T}`

/**
 * #419: what a view keeps per column (`view_columns`, keyed like `columns`), in one record, so a change that re-keys
 * the columns re-keys it in one place: `reads` (SCHEMA-17, above); `follow`, what SQLite renames or re-expands for it
 * (SQLT-84, jsql-view-follow.ts; `null`: nothing, and every PostgreSQL column); `base`, the name SQLite derives its
 * name from when that is not its name (`k` of `k:1`, SQLT-84, jsql-view-follow-names.ts; `null`: none). "None" is
 * `null`, not `never`: `never` passes every `extends` test of the walks that read these fields. An interface, so the
 * state holds no earlier state (TLVL-5, TLVL-9) and a declaration file can name it (TLVL-23).
 */
export interface ViewColumn<Reads, Follow = null, Base = null> {
	reads: Reads
	follow: Follow
	base: Base
}

/** SQLT-84 (jsql-view-follow.ts): a follow ref of a `*` column (an alias, so the stored object keeps nothing of the walk, #192). */
export type StarRef<Tab, N> = { star: Tab; nullable: N }

/**
 * #408: a column named by its expression's text; `Refs`: the table columns (`schema.table.column`) it names, those
 * it names inside a subquery marked {@link SubRef} (#423), with `~schema.table.` for each table a subquery reads;
 * `Text`: the text as segments at the names SQLite rewrites (`TextSegment`, src/core/jsql-view-text.ts, #426).
 */
export type ExprRef<Refs, Text> = { expr: Refs; text: Text }

/** #423: the mark of a ref an expression's subquery names (`~schema.table.column`). */
export type SubRef = "~"

/** A ref of the table column (or with `C` `""`, of the table) either outside or inside a subquery. */
export type AnyRef<Tab extends string, C extends string> = `${"" | SubRef}${Tab}.${C}`

/**
 * A {@link ViewColumn} built by an alias of its parts (TLVL-5): a reference written inside a conditional type is
 * deferred with that type's whole scope, which the state then keeps, and every query over it instantiated it again
 * (#419: a query of a SQLite chain cost twice as much).
 */
export type ViewColumnOf<Reads, Follow = null, Base = null> = ViewColumn<Reads, Follow, Base>

/**
 * The `view_columns` of a view. Readers infer them with this constraint and index the fields (`VC[K]["follow"]`): an
 * indexed access over the union of a view's columns is one type, a conditional type per column is one instantiation
 * each, on every ALTER of the chain (#419).
 */
export type ViewColumns = { [K: string]: ViewColumn<unknown, unknown, unknown> }

/** A view's reads per column; a view without them (a schema state built by hand) reads everything untracked. */
type LineageOf<Data, C> = Data extends { view_columns: infer VC extends ViewColumns }
	? { [K in keyof VC]: VC[K]["reads"] }
	: { [K in keyof C]: UntrackedRead }

/**
 * SCHEMA-17, #315: the relation `Data` with every column whose lineage meets `Match` nullable (views only; the
 * change walk is jsql-view-walk.ts). A column SQLite left out (`left_out`, SQLT-84) is widened too, so it comes back
 * nullable.
 */
export type ViewWidened<Data, Match extends string> = Data extends {
	kind: "view"
	columns: infer C extends Record<string, SqlTypeShape>
}
	? LineageOf<Data, C> extends infer L
		? [{ [K in keyof L]: [Extract<L[K], Match>] extends [never] ? never : K }[keyof L]] extends [infer Hit]
			? [Hit] extends [never]
				? Data
				: Data extends { left_out: infer H }
					? ReplaceProp<ReplaceProp<Data, "columns", Widened<C, Hit>>, "left_out", Widened<H, Hit>>
					: ReplaceProp<Data, "columns", Widened<C, Hit>>
			: Data
		: Data
	: Data

/** The types `C` with those of the keys `Hit` nullable, from pairs (#192). */
type Widened<C, Hit> = {
	[K in keyof C]-?: [K, K extends Hit ? DeepNullable<C[K]> : C[K]]
}[keyof C] extends infer E extends Pair
	? ObjectOf<E>
	: never

/** The type with NULL allowed at every level an array element nests (`array[name]` gets NULL elements too). */
type DeepNullable<T> = T extends { type: infer Ty extends string; arg: infer A }
	? SqlTypeOf<Ty, A extends SqlTypeShape ? DeepNullable<A> : A, true>
	: T

/**
 * SCHEMA-17, #315: the view `V` with its lineage after a rename: of the column `From` (`schema.table.column`) to
 * `To`, or with `Table`, of the table `From` (`schema.table`) to `To`, so a later DROP NOT NULL still finds it.
 */
export type ViewLineageRenamed<V, From extends string, To extends string, Table extends boolean> = V extends {
	kind: "view"
	view_columns: infer VC
}
	? { [K in keyof VC]-?: [K, RenamedColumn<VC[K], From, To, Table>] }[keyof VC] extends infer E extends Pair
		? ReplaceProp<V, "view_columns", ObjectOf<E>>
		: V
	: V

type RenamedColumn<X, From extends string, To extends string, Table extends boolean> =
	X extends ViewColumn<infer R, infer F, infer B> ? ViewColumnOf<RenamedRead<R, From, To, Table>, F, B> : X

type RenamedRead<R, From extends string, To extends string, Table extends boolean> = R extends string
	? Table extends true
		? R extends `${From}.${infer Col}`
			? `${To}.${Col}`
			: R
		: R extends From
			? To
			: R
	: R
