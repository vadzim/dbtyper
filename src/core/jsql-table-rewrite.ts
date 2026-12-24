import type { JsqlDataShape } from "./jsql-shapes.ts"
import type { FromEntries, ObjectOf, OmitProp, PropertyPair as Pair } from "./type-utils.ts"
import type { WithoutName } from "./jsql-columns.ts"
import type { JsqlConstraints } from "./jsql-constraints.ts"
import type { JsqlPrimaryKeyOf } from "./jsql-utils.ts"

/** The fields of a table that RENAME COLUMN changes. */
type RenameFields = "columns" | "column_facts" | "order" | "spelled" | "primary_key" | "constraints" | "user_types"

/**
 * #444: RENAME COLUMN rebuilds the table in one pass, as `JsqlDbAddColumn` does (src/core/jsql-add-column.ts): the
 * table's fields are walked once and each field it changes is computed from the table (columns, facts, order,
 * spellings, primary key, constraints, user types). The `ObjectOf` is the result of its own alias
 * ({@link RenamedTable}), never the check type of a conditional here: written there it kept this alias's mapper,
 * and every later state instantiated it again (40 renames: 2.5x the instantiations).
 */
export type JsqlTableRenameColumn<
	Table extends JsqlDataShape<"table"> | null,
	Old extends string,
	New extends string,
	Spelling extends string,
> =
	Table extends JsqlDataShape<"table">
		? Old extends keyof Table["columns"]
			? // the pairs read once more (`OmitProp` of nothing): the object `RenamedTable` builds, kept as the state,
				// made each later step deeper (TS2589 in test/stress/view-lineage-long-chain after 40 renames)
				OmitProp<RenamedTable<Table, Old, New, Spelling>, never> extends infer T extends JsqlDataShape<"table">
				? T
				: never
			: null
		: null

/** The renamed table (see {@link JsqlTableRenameColumn}). */
type RenamedTable<
	Table extends JsqlDataShape<"table">,
	Old extends string,
	New extends string,
	Spelling extends string,
> = { [P in keyof Table]-?: [P, Table[P]] }[keyof Table] extends infer Own extends Pair
	? ObjectOf<
			| (Own extends readonly [RenameFields, unknown] ? never : Own)
			| ["columns", Renamed<Table["columns"], Old, New>]
			| ["column_facts", Renamed<Table["column_facts"], Old, New, {}>]
			| (Table extends { order: infer O extends readonly string[] } ? ["order", RenameName<O, Old, New>] : never)
			| (Table extends { spelled: infer S }
					? ["spelled", Respelled<S, Old, New, Spelling>]
					: [Spelling] extends [never]
						? never
						: ["spelled", ObjectOf<[New, Spelling]>])
			| (Table extends { primary_key: infer P } ? ["primary_key", RenamedPk<P, Old, New>] : never)
			| (Table extends { constraints: infer K } ? ["constraints", RenamedConstraints<K, Old, New>] : never)
			| (Table extends { user_types: infer U }
					? ["user_types", Old extends keyof U ? Renamed<U, Old, New> : U]
					: never)
		>
	: never

/** A renamed column stays in the PRIMARY KEY under its new name. */
type RenamedPk<P, Old extends string, New extends string> = P extends {
	columns: infer C extends string
	name: infer N extends string
}
	? Old extends C
		? JsqlPrimaryKeyOf<Exclude<C, Old> | New, N>
		: P
	: P

/** `M` with the key `Old` renamed to `New`, its value kept (`Add`: the value of `New` when `M` has no `Old`). */
type Renamed<M, Old extends string, New extends string, Add = never> = {
	[P in keyof M]-?: [P, M[P]]
}[keyof M] extends infer E extends Pair
	? ObjectOf<
			| Exclude<E, readonly [Old, unknown]>
			| (Old extends E[0]
					? E extends readonly [Old, infer V]
						? [New, V]
						: never
					: [Add] extends [never]
						? never
						: [New, Add])
		>
	: never

/** The spellings without `Old`'s and with `New`'s (`never`: none). */
type Respelled<S, Old extends string, New extends string, Spelling extends string> = {
	[P in keyof S]-?: [P, S[P]]
}[keyof S] extends infer E extends Pair
	? ObjectOf<Exclude<E, readonly [Old, unknown]> | ([Spelling] extends [never] ? never : [New, Spelling])>
	: never

/** The constraints with the column `Old` (in what each named constraint involves) renamed to `New`. */
type RenamedConstraints<K, Old extends string, New extends string> = K extends {
	names: infer N extends string
	columns: infer M
}
	? { [P in keyof M]-?: [P, Old extends M[P] ? Exclude<M[P], Old> | New : M[P]] }[keyof M] extends infer E extends
			Pair
		? JsqlConstraints<N, FromEntries<E>, K extends { refs: infer R } ? R : {}>
		: K
	: K

/** `Names` with `Old` replaced by `New` in place. */
type RenameName<
	Names extends readonly string[],
	Old extends string,
	New extends string,
	Acc extends readonly string[] = [],
> = Names extends readonly [infer H extends string, ...infer R extends readonly string[]]
	? RenameName<R, Old, New, [...Acc, H extends Old ? New : H]>
	: Acc

/** The fields of a table that DROP COLUMN changes besides `columns` and `column_facts` (tables with an `order`). */
type DropFields = "order" | "spelled" | "user_types" | "primary_key" | "constraints"

/**
 * DROP COLUMN (TYPE-18 CASCADE: `Cols` a union) in one pass (#444, as {@link JsqlTableRenameColumn}): the columns and
 * their facts go, and in a table with an `order` (not one built by hand in low-level tests) also their place,
 * spellings and user types, the PRIMARY KEY they are part of (CORE-15) and the named constraints that involve them
 * (#179).
 */
export type JsqlTableDropColumns<Table, Cols extends string> =
	Table extends JsqlDataShape<"table">
		? [Cols] extends [never]
			? Table
			: TableWithout<Table, Cols> extends infer T extends JsqlDataShape<"table">
				? T
				: Table
		: Table

type TableWithout<Table extends JsqlDataShape<"table">, Cols extends string> = {
	[P in keyof Table]-?: [P, Table[P]]
}[keyof Table] extends infer Own extends Pair
	? ObjectOf<
			| (Own extends readonly ["columns" | "column_facts", unknown]
					? never
					: Table extends { order: readonly string[] }
						? Own extends readonly [DropFields, unknown]
							? never
							: Own
						: Own)
			| ["columns", OmitProp<Table["columns"], Cols>]
			| ["column_facts", OmitProp<Table["column_facts"], Cols>]
			| (Table extends { order: infer O extends readonly string[] }
					? | ["order", WithoutName<O, Cols>]
						| (Table extends { spelled: infer S } ? ["spelled", WithoutKeys<S, Cols>] : never)
						| (Table extends { user_types: infer U } ? ["user_types", WithoutKeys<U, Cols>] : never)
						| (Table extends { primary_key: infer P extends { columns: string } }
								? [Extract<Cols, P["columns"]>] extends [never]
									? ["primary_key", P]
									: never
								: never)
						| (Table extends { constraints: infer K }
								? ["constraints", ConstraintsWithout<K, Cols>]
								: never)
					: never)
		>
	: never

/** `M` without the keys `Cols` (none of them: `M` itself). */
type WithoutKeys<M, Cols extends string> = [Extract<Cols, keyof M>] extends [never] ? M : OmitProp<M, Cols>

/** #179: PostgreSQL drops the named constraints that involve a dropped column, with or without CASCADE. */
type ConstraintsWithout<K, Cols extends string> = K extends { names: infer N extends string; columns: infer M }
	? { [P in keyof M]: [Extract<Cols, M[P]>] extends [never] ? never : P }[keyof M] extends infer Gone extends string
		? [Gone] extends [never]
			? K
			: JsqlConstraints<Exclude<N, Gone>, OmitProp<M, Gone>, OmitProp<K extends { refs: infer R } ? R : {}, Gone>>
		: K
	: K
