import type { AsDb, JsqlDatabaseShape } from "./jsql-shapes.ts"
import type { SqlTypeOf, SqlTypeShape } from "./sql-type-shape.ts"
import type { ObjectOf, PropertyPair as Pair, ReplaceProp } from "./type-utils.ts"
import type { JsqlSchemaRelations, JsqlSchemaWithSets } from "./jsql-sets.ts"

/**
 * SCHEMA-17, #315: a view is evaluated against its tables as they are now. Each view keeps `lineage`: per column, the
 * base columns its expression reads (`schema.table.column`, a union; a view read gives that view's own lineage, so
 * views over views hold base columns only), or {@link UntrackedRead} where a read is not followed column by column (a
 * CTE, a subquery in FROM, a set operation, a FROM function).
 */
export type UntrackedRead = "?"

/** A view's lineage; a view without one (a schema state built by hand) reads everything untracked. */
type LineageOf<Data, C> = Data extends { lineage: infer L } ? L : { [K in keyof C]: UntrackedRead }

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
		? Data extends { kind: "view"; columns: infer C }
			? LineageOf<Data, C> extends infer L
				? Extract<L[keyof L], Match>
				: never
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
	lineage: infer L
}
	? { [K in keyof L]-?: [K, RenamedRead<L[K], From, To, Table>] }[keyof L] extends infer E extends Pair
		? ReplaceProp<V, "lineage", ObjectOf<E>>
		: V
	: V

type RenamedRead<R, From extends string, To extends string, Table extends boolean> = R extends string
	? Table extends true
		? R extends `${From}.${infer Col}`
			? `${To}.${Col}`
			: R
		: R extends From
			? To
			: R
	: R
