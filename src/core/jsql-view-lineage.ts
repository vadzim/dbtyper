import type { JsqlDatabaseShape } from "./jsql-shapes.ts"
import type { SqlTypeOf, SqlTypeShape } from "./sql-type-shape.ts"
import type { FromEntries, ReplaceProp } from "./type-utils.ts"
import type { JsqlSchemaWithSets } from "./jsql-sets.ts"

/**
 * SCHEMA-17, #315: a view is evaluated against its tables as they are now. Each view keeps `lineage`: per column, the
 * base columns its expression reads (`schema.table.column`, a union; a view read gives that view's own lineage, so
 * views over views hold base columns only), or {@link UntrackedRead} where a read is not followed column by column (a
 * CTE, a subquery in FROM, a set operation, a FROM function).
 */
export type UntrackedRead = "?"

/** The relation `Data` of `Sets` with every column whose lineage meets `Refs` (or is untracked) widened. */
type ViewWidened<Data, Refs extends string> = Data extends {
	kind: "view"
	lineage: infer L
	columns: infer C extends Record<string, SqlTypeShape>
}
	? [{ [K in keyof L]: [Extract<L[K], Refs | UntrackedRead>] extends [never] ? never : K }[keyof L]] extends [
			infer Hit extends keyof C,
		]
		? [Hit] extends [never]
			? Data
			: ReplaceProp<
					Data,
					"columns",
					FromEntries<{ [K in keyof C]-?: [K, K extends Hit ? DeepNullable<C[K]> : C[K]] }[keyof C]>
				>
		: Data
	: Data

/** The type with NULL allowed at every level an array element nests (`array[name]` gets NULL elements too). */
export type DeepNullable<T> = T extends { type: infer Ty extends string; arg: infer A }
	? SqlTypeOf<Ty, A extends SqlTypeShape ? DeepNullable<A> : A, true>
	: T

/** Some view of the chain reads one of `Refs`, or has an untracked read. */
type AnyViewReads<Db extends JsqlDatabaseShape, Refs extends string> = {
	[S in keyof Db["schemas"]]: Db["schemas"][S] extends { sets: infer Sets }
		? {
				[T in keyof Sets]: Sets[T] extends { kind: "view"; lineage: infer L }
					? Extract<L[keyof L], Refs | UntrackedRead>
					: never
			}[keyof Sets]
		: never
}[keyof Db["schemas"]]

/**
 * SCHEMA-17, #315: after `ALTER COLUMN … DROP NOT NULL` of `Ref` (`schema.table.column`), the view columns that read
 * it (or whose reads are untracked) are nullable. One walk over the schemas; a DROP NOT NULL is rare.
 */
export type JsqlDbWidenViews<Db extends JsqlDatabaseShape, Ref extends string> = [AnyViewReads<Db, Ref>] extends [never]
	? Db
	: AsDb<
			ReplaceProp<
				Db,
				"schemas",
				{
					[S in keyof Db["schemas"]]: Db["schemas"][S] extends { sets: infer Sets }
						? JsqlSchemaWithSets<Db["schemas"][S], { [T in keyof Sets]: ViewWidened<Sets[T], Ref> }>
						: Db["schemas"][S]
				}
			>,
			Db
		>

type AsDb<T, Db extends JsqlDatabaseShape> = T extends JsqlDatabaseShape ? T : Db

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
	? [Exclude<AnyViewReads<Db, Match>, UntrackedRead>] extends [never]
		? Db
		: AsDb<
				ReplaceProp<
					Db,
					"schemas",
					{
						[S in keyof Db["schemas"]]: Db["schemas"][S] extends { sets: infer Sets }
							? JsqlSchemaWithSets<
									Db["schemas"][S],
									{
										[T in keyof Sets]: Sets[T] extends { kind: "view"; lineage: infer L }
											? ReplaceProp<
													Sets[T],
													"lineage",
													FromEntries<
														{
															[K in keyof L]-?: [K, RenamedRead<L[K], From, To, Table>]
														}[keyof L]
													>
												>
											: Sets[T]
									}
								>
							: Db["schemas"][S]
					}
				>,
				Db
			>
	: never

type RenamedRead<R, From extends string, To extends string, Table extends boolean> = R extends string
	? Table extends true
		? R extends `${From}.${infer Col}`
			? `${To}.${Col}`
			: R
		: R extends From
			? To
			: R
	: R
