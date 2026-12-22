import type { AsDb, JsqlDatabaseShape } from "./jsql-shapes.ts"
import type { SqlTypeOf, SqlTypeShape } from "./sql-type-shape.ts"
import type { ObjectOf, PropertyPair as Pair, ReplaceProp } from "./type-utils.ts"
import type { JsqlSchemaRelations, JsqlSchemaWithSets } from "./jsql-sets.ts"

/**
 * SCHEMA-17, #315: a view is evaluated against its tables as they are now. Each view keeps, per column, its `reads`
 * (its lineage): the base columns its expression reads (`schema.table.column`, a union; a view read gives that view's
 * own lineage, so views over views hold base columns only), or {@link UntrackedRead} where a read is not followed
 * column by column (a CTE, a subquery in FROM, a set operation, a FROM function).
 */
export type UntrackedRead = "?"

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

/** The relation `Data` with every column whose lineage meets `Match` widened (views only). */
type ViewWidened<Data, Match extends string> = Data extends {
	kind: "view"
	columns: infer C extends Record<string, SqlTypeShape>
}
	? LineageOf<Data, C> extends infer L
		? [{ [K in keyof L]: [Extract<L[K], Match>] extends [never] ? never : K }[keyof L]] extends [
				infer Hit extends keyof C,
			]
			? [Hit] extends [never]
				? Data
				: { [K in keyof C]-?: [K, K extends Hit ? DeepNullable<C[K]> : C[K]] }[keyof C] extends infer E extends
							Pair
					? ReplaceProp<Data, "columns", ObjectOf<E>>
					: Data
			: Data
		: Data
	: Data

/** The type with NULL allowed at every level an array element nests (`array[name]` gets NULL elements too). */
type DeepNullable<T> = T extends { type: infer Ty extends string; arg: infer A }
	? SqlTypeOf<Ty, A extends SqlTypeShape ? DeepNullable<A> : A, true>
	: T

/** The reads of the chain's views that meet `Match`. */
type AnyViewReads<Db extends JsqlDatabaseShape, Match extends string> = {
	[S in keyof Db["schemas"]]: JsqlSchemaRelations<Db["schemas"][S]> extends infer Data
		? Data extends { kind: "view" }
			? Data extends { view_columns: infer VC extends ViewColumns }
				? Extract<VC[keyof VC]["reads"], Match>
				: Extract<UntrackedRead, Match>
			: never
		: never
}[keyof Db["schemas"]]

/**
 * SCHEMA-17, #315: the view columns that read `Refs` are nullable: after `ALTER COLUMN … DROP NOT NULL` of
 * `schema.table.column` (with `Untracked`, untracked reads too), or when a view `schema.view` that other views read is
 * replaced (`schema.view.${string}`: the views now read whatever the new one reads). One walk over the schemas.
 */
export type JsqlDbWidenViews<Db extends JsqlDatabaseShape, Refs extends string, Untracked extends boolean = true> =
	Refs | (Untracked extends true ? UntrackedRead : never) extends infer Match extends string
	? [AnyViewReads<Db, Match>] extends [never]
		? Db
		: AsDb<ReplaceProp<Db, "schemas", WidenedSchemas<Db["schemas"], Match>>, Db>
	: never

/**
 * SCHEMA-17, #315: the lineage of the views after a rename: of the column `From` (`schema.table.column`) to `To`, or
 * with `Table`, of the table `From` (`schema.table`) to `To`, so a later DROP NOT NULL still finds the views.
 */
export type JsqlDbRenameViewLineage<
	Db extends JsqlDatabaseShape,
	From extends string,
	To extends string,
	Table extends boolean = false,
> = (Table extends true ? `${From}.${string}` : From) extends infer Match extends string
	? [AnyViewReads<Db, Match>] extends [never]
		? Db
		: AsDb<ReplaceProp<Db, "schemas", RenamedSchemas<Db["schemas"], From, To, Table>>, Db>
	: never

/**
 * #192, #408: the new schemas, schema and relations are built from `[key, value]` pairs (`ObjectOf`); a mapped type
 * over the earlier state keeps that state alive, and a long chain of DROP NOT NULL or view replacements hits TS2589,
 * as the view follow walk did (113b2fb1).
 */
type WidenedSchemas<Schemas, Match extends string> = {
	[S in keyof Schemas]-?: [
		S,
		Schemas[S] extends { sets: infer Sets }
			? { [T in keyof Sets]-?: [T, ViewWidened<Sets[T], Match>] }[keyof Sets] extends infer E extends Pair
				? JsqlSchemaWithSets<Schemas[S], ObjectOf<E>>
				: Schemas[S]
			: Schemas[S],
	]
}[keyof Schemas] extends infer E extends Pair
	? ObjectOf<E>
	: never

/** {@link WidenedSchemas} for {@link JsqlDbRenameViewLineage}. */
type RenamedSchemas<Schemas, From extends string, To extends string, Table extends boolean> = {
	[S in keyof Schemas]-?: [
		S,
		Schemas[S] extends { sets: infer Sets }
			? { [T in keyof Sets]-?: [T, RenamedLineage<Sets[T], From, To, Table>] }[keyof Sets] extends infer E extends
					Pair
				? JsqlSchemaWithSets<Schemas[S], ObjectOf<E>>
				: Schemas[S]
			: Schemas[S],
	]
}[keyof Schemas] extends infer E extends Pair
	? ObjectOf<E>
	: never

type RenamedLineage<V, From extends string, To extends string, Table extends boolean> = V extends {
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
