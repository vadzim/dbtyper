import type { JsqlDatabaseShape, JsqlDataShape } from "../core/jsql-shapes.ts"
import type { JsqlDbGetData, JsqlDbReplaceData } from "../core/jsql-utils.ts"
import type { WithProp, WithoutProp } from "./parse-create-table-partition.ts"
import type { ChildrenOf } from "./parse-create-table-inherits.ts"

/**
 * PGT-73: the INHERITS links, `children` on a parent and `parents` on a child (tuples of `schema.table`, written by
 * src/parser/parse-create-table-inherits.ts), follow a table renamed or dropped, so a later table of the old name is
 * no child (#463). Tables with neither link pay one property check.
 */

/** The bare table names of `L` (`schema.table`) not in `Except`, joined with `, ` (the 3220 and 3221 texts). */
export type TableNames<L extends readonly string[], Except = never, Acc extends string = ""> = L extends readonly [
	infer H extends string,
	...infer R extends readonly string[],
]
	? TableNames<
			R,
			Except,
			H extends Except ? Acc : H extends `${string}.${infer T}` ? (Acc extends "" ? T : `${Acc}, ${T}`) : Acc
		>
	: Acc

type ParentsOf<D> = D extends { parents: infer L extends readonly string[] } ? L : []

type InheritedOf<C> = C extends { inherited_columns: infer I } ? I : never

/** `L` with `From` replaced by `To` (`To = never`: removed). */
type Swap<
	L extends readonly string[],
	From extends string,
	To extends string,
	Acc extends readonly string[] = [],
> = L extends readonly [infer H extends string, ...infer R extends readonly string[]]
	? Swap<R, From, To, H extends From ? ([To] extends [never] ? Acc : [...Acc, To]) : [...Acc, H]>
	: Acc

/** `Db` with the list `Prop` of each table of `L` swapping `From` for `To`. */
type SwapIn<
	Db extends JsqlDatabaseShape,
	L extends readonly string[],
	Prop extends "children" | "parents",
	From extends string,
	To extends string,
> = L extends readonly [`${infer S}.${infer N}`, ...infer R extends readonly string[]]
	? JsqlDbGetData<Db, S, N> extends infer D extends JsqlDataShape<"table">
		? JsqlDbReplaceData<
				Db,
				S,
				N,
				WithProp<D, Prop, Swap<Prop extends "children" ? ChildrenOf<D> : ParentsOf<D>, From, To>>
			> extends infer Db2 extends JsqlDatabaseShape
			? SwapIn<Db2, R, Prop, From, To>
			: never
		: SwapIn<Db, R, Prop, From, To>
	: Db

/** `ALTER TABLE Sch.Old RENAME TO New` of the table `D`: its parents and children name `Sch.New`. */
export type RelinkRenamed<
	Db extends JsqlDatabaseShape,
	D,
	Sch extends string,
	Old extends string,
	New extends string,
> = D extends { parents: readonly string[] } | { children: readonly string[] }
	? SwapIn<
			SwapIn<Db, ParentsOf<D>, "children", `${Sch}.${Old}`, `${Sch}.${New}`>,
			ChildrenOf<D>,
			"parents",
			`${Sch}.${Old}`,
			`${Sch}.${New}`
		>
	: Db

/** The table `Sch.Name` (`D`) dropped: its parents no longer list it. */
export type UnlinkDropped<Db extends JsqlDatabaseShape, D, Sch extends string, Name extends string> = D extends {
	parents: infer L extends readonly string[]
}
	? SwapIn<Db, L, "children", `${Sch}.${Name}`, never>
	: Db

/** The table `D` without the `ALTER TABLE ONLY` mark of `ParseAlterInherited` (a RENAME TO moves it). */
export type NoOnlyMark<D> = D extends JsqlDataShape & { alter_only: true } ? WithoutProp<D, "alter_only"> : D

/** `Db` after DROP COLUMN `Col` of `Sch.Tab`: a table with children notes it for its ALTER (`ParseAlterInherited`). */
export type MarkDropped<Db extends JsqlDatabaseShape, Sch extends string, Tab extends string, Col extends string> =
	JsqlDbGetData<Db, Sch, Tab> extends infer D extends JsqlDataShape<"table"> & {
		children: readonly [string, ...string[]]
	}
		? JsqlDbReplaceData<
				Db,
				Sch,
				Tab,
				WithProp<D, "alter_dropped", (D extends { alter_dropped: infer O } ? O : never) | Col>
			>
		: Db

/** `ALTER TABLE ONLY p DROP COLUMN`: each child of `L` keeps the columns `Dropped` as its own. */
export type KeepAsOwn<Db extends JsqlDatabaseShape, L extends readonly string[], Dropped> = [Dropped] extends [never]
	? Db
	: L extends readonly [`${infer S}.${infer N}`, ...infer R extends readonly string[]]
		? JsqlDbGetData<Db, S, N> extends infer C extends JsqlDataShape<"table">
			? JsqlDbReplaceData<
					Db,
					S,
					N,
					WithProp<C, "inherited_columns", Exclude<InheritedOf<C>, Dropped>>
				> extends infer Db2 extends JsqlDatabaseShape
				? KeepAsOwn<Db2, R, Dropped>
				: never
			: KeepAsOwn<Db, R, Dropped>
		: Db
