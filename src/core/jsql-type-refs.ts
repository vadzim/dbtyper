import type { AsDb, JsqlDatabaseShape } from "./jsql-shapes.ts"
import type { DialectFact } from "./dialect.ts"
import type { FromEntries, OmitProp, ReplaceProp } from "./type-utils.ts"
import type { JsqlSchemaRelationPairs, JsqlSchemaWithSets } from "./jsql-sets.ts"
import type { JsqlConstraints, JsqlConstraintNames, ConstraintColumns, JsqlConstraintRefs } from "./jsql-constraints.ts"
import type { JsqlDbGetData } from "./jsql-utils.ts"

/**
 * The schema an UNQUALIFIED table or view name is looked up in: the default schema, except where the dialect has temp objects
 * (`tempObjects`), which are searched first (SQLT-25).
 */
export type UnqualifiedSchema<Db extends JsqlDatabaseShape, Name extends string> =
	DialectFact<Db, "tempObjects"> extends true
		? JsqlDbGetData<Db, "temp", Name> extends null
			? Db["defaultSchema"]
			: "temp"
		: Db["defaultSchema"]

import type { JsqlTableDropColumns } from "./jsql-table-rewrite.ts"

/** TYPE-18: the column is the enum `[name, schema]`, or an array of it. */
type IsEnumColumn<Col, Name extends string, Sch extends string> = Col extends {
	type: "enum"
	arg: readonly [Name, Sch]
}
	? true
	: Col extends { type: "array"; arg: infer Elem }
		? IsEnumColumn<Elem, Name, Sch>
		: false

/**
 * TYPE-18: the columns of a table or view that use the type `Sch.Name`: an enum by the column type, a domain or
 * composite type (#179) by the table's `user_types` (a domain column's type is its base type).
 */
type TypeColumnNames<Data, Name extends string, Sch extends string, Enum extends boolean> = Enum extends true
	? | (Data extends { columns: infer Cols }
				? { [C in keyof Cols]: IsEnumColumn<Cols[C], Name, Sch> extends true ? C : never }[keyof Cols] & string
				: never)
		// #214: a view that reads an enum column outside its output (WHERE, a window definition, …) keeps it in `user_types`
		| (Data extends { kind: "view" } ? UserTypeColumnNames<Data, Name, Sch> : never)
	: UserTypeColumnNames<Data, Name, Sch>

type UserTypeColumnNames<Data, Name extends string, Sch extends string> = Data extends { user_types: infer U }
	? { [C in keyof U]: U[C] extends `${Sch}.${Name}` ? C : never }[keyof U] & string
	: never

type TypeUserSets<Db extends JsqlDatabaseShape, Name extends string, Sch extends string, Enum extends boolean> = {
	[S in keyof Db["schemas"]]: Db["schemas"][S] extends { sets: infer Sets }
		? { [T in keyof Sets]: [TypeColumnNames<Sets[T], Name, Sch, Enum>] extends [never] ? never : T }[keyof Sets]
		: never
}[keyof Db["schemas"]]

/**
 * TYPE-18: some column of a table or view of the chain has the type `Sch.Name` (PostgreSQL refuses to drop it). `Enum`:
 * the type is an enum (else a domain or composite type).
 */
export type JsqlDbTypeInUse<
	Db extends JsqlDatabaseShape,
	Sch extends string,
	Name extends string,
	Enum extends boolean,
> = [TypeUserSets<Db, Name, Sch, Enum>] extends [never] ? false : true

/** The columns of the type `Sch.Name` in the chain's tables, as `schema.table.column` (#207: the FOREIGN KEYs to them go too). */
export type JsqlDbTypeColumnRefs<
	Db extends JsqlDatabaseShape,
	Sch extends string,
	Name extends string,
	Enum extends boolean,
> = {
	[S in keyof Db["schemas"]]: Db["schemas"][S] extends { sets: infer Sets }
		? {
				[T in keyof Sets]: Sets[T] extends { kind: "table" }
					? `${S & string}.${T & string}.${TypeColumnNames<Sets[T], Name, Sch, Enum>}`
					: never
			}[keyof Sets]
		: never
}[keyof Db["schemas"]]

/**
 * TYPE-18, DROP TYPE | DOMAIN … CASCADE as in PostgreSQL: the columns of the type go from their tables (with the
 * primary key and the named constraints that involve them, #179), and the views that select an enum column go as a
 * whole.
 */
export type JsqlDbDropTypeUsers<
	Db extends JsqlDatabaseShape,
	Sch extends string,
	Name extends string,
	Enum extends boolean,
> = ReplaceProp<
	Db,
	"schemas",
	{
		[S in keyof Db["schemas"]]: Db["schemas"][S] extends { sets: infer Sets }
			? JsqlSchemaWithSets<
					Db["schemas"][S],
					{
						[
							T in keyof Sets as Sets[T] extends { kind: "view" }
								? [TypeColumnNames<Sets[T], Name, Sch, Enum>] extends [never]
									? T
									: never
								: T
						]: JsqlTableDropColumns<Sets[T], TypeColumnNames<Sets[T], Name, Sch, Enum>>
					}
				>
			: Db["schemas"][S]
	}
>

/**
 * #207: the FOREIGN KEYs of the chain that reference one of `Refs` (`schema.table.column`), as `table.constraint`
 * (`never`: none). `Except` is a constraint the drop removes anyway (`table.constraint`: it involves a dropped column).
 */
export type JsqlDbReferencingConstraints<
	Db extends JsqlDatabaseShape,
	Refs extends string,
	Except extends string = never,
> = Exclude<
	{
		[S in keyof Db["schemas"]]: JsqlSchemaRelationPairs<Db["schemas"][S]> extends infer E
			? E extends readonly [infer T, { constraints: { refs: infer R } }]
				? // #444: a table none of whose FOREIGN KEYs references `Refs` is skipped before its keys are mapped
					[Extract<R[keyof R], Refs>] extends [never]
					? never
					: {
							[N in keyof R]: [Extract<R[N], Refs>] extends [never]
								? never
								: `${T & string}.${N & string}`
						}[keyof R]
				: never
			: never
	}[keyof Db["schemas"]],
	Except
>

/** The named constraints of the table `Tab` that involve one of the columns `Cols`, as `Tab.constraint`. */
export type JsqlTableConstraintsOn<Tbl, Tab extends string, Cols extends string> = Tbl extends {
	constraints: { columns: infer M }
}
	? { [K in keyof M]: [Extract<Cols, M[K]>] extends [never] ? never : `${Tab}.${K & string}` }[keyof M]
	: never

/**
 * #207, DROP COLUMN … CASCADE (and TYPE-18 CASCADE) as in PostgreSQL: the FOREIGN KEYs that reference one of `Refs`
 * leave their tables.
 */
export type JsqlDbDropReferencingConstraints<Db extends JsqlDatabaseShape, Refs extends string> = AsDb<
	[JsqlDbReferencingConstraints<Db, Refs>] extends [never]
		? Db
		: ReplaceProp<
				Db,
				"schemas",
				{
					[S in keyof Db["schemas"]]: Db["schemas"][S] extends { sets: infer Sets }
						? JsqlSchemaWithSets<
								Db["schemas"][S],
								{ [T in keyof Sets]: TableWithoutReferencing<Sets[T], Refs> }
							>
						: Db["schemas"][S]
				}
			>,
	Db
>

/** `T` as a database state (the rebuilt state of a `ReplaceProp`), else `Db`. */
/** The table without its FOREIGN KEYs that reference one of `Refs`. */
type TableWithoutReferencing<Tbl, Refs extends string> =
	JsqlConstraintRefs<Tbl> extends infer R
		? { [N in keyof R]: [Extract<R[N], Refs>] extends [never] ? never : N }[keyof R] extends infer Gone extends
				string
			? [Gone] extends [never]
				? Tbl
				: ReplaceProp<
						Tbl,
						"constraints",
						JsqlConstraints<
							Exclude<JsqlConstraintNames<Tbl>, Gone>,
							OmitProp<ConstraintColumns<Tbl>, Gone>,
							OmitProp<R, Gone>
						>
					>
			: Tbl
		: Tbl

/**
 * #207: the FOREIGN KEY refs of the chain after a rename: of the column `From` (`schema.table.column`) to `To`, or with
 * `Table`, of the table `From` (`schema.table`) to `To`, so a later DROP COLUMN still finds them.
 */
export type JsqlDbRenameRefs<
	Db extends JsqlDatabaseShape,
	From extends string,
	To extends string,
	Table extends boolean = false,
> = (Table extends true ? `${From}.${string}` : From) extends infer Match extends string
	? [JsqlDbReferencingConstraints<Db, Match>] extends [never]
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
										[T in keyof Sets]: JsqlConstraintRefs<Sets[T]> extends infer R
											? [{ [N in keyof R]: Extract<R[N], Match> }[keyof R]] extends [never]
												? Sets[T]
												: ReplaceProp<
														Sets[T],
														"constraints",
														JsqlConstraints<
															JsqlConstraintNames<Sets[T]>,
															ConstraintColumns<Sets[T]>,
															FromEntries<
																{
																	[N in keyof R]-?: [
																		N,
																		RenamedRef<R[N], From, To, Table>,
																	]
																}[keyof R]
															>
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

type RenamedRef<R, From extends string, To extends string, Table extends boolean> = R extends string
	? Table extends true
		? R extends `${From}.${infer Col}`
			? `${To}.${Col}`
			: R
		: R extends From
			? To
			: R
	: R
