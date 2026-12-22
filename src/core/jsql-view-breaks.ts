import type { JsqlDatabaseShape } from "./jsql-shapes.ts"
import type { DialectFact } from "./dialect.ts"
import type { Nullable, SqlTypeShape } from "./sql-type-shape.ts"
import type { LastOf, ObjectOf, OmitProp, PropertyPair as Pair, ReplaceProp } from "./type-utils.ts"
import type { JsqlSchemaRelationPairs, JsqlSchemaRelations, JsqlSchemaWithSets } from "./jsql-sets.ts"
import type { JsqlDbGetData } from "./jsql-utils.ts"
import type { StarRef } from "./jsql-view-follow.ts"
import type { JsqlViewSettled } from "./jsql-view-follow-names.ts"

/**
 * SQLT-86: SQLite checks its views again after RENAME COLUMN and DROP COLUMN and rejects the ALTER when one no longer
 * parses; after ADD COLUMN, and after DROP TABLE and CREATE TABLE of the name, it checks nothing, and a view that no
 * longer matches fails when read. A SQLite view keeps, besides `follow` (SQLT-84, jsql-view-follow.ts):
 * - `uses`: the table columns its SQL names anywhere (select list, WHERE, JOIN ON, any expression, its subqueries and
 *   CTEs): `schema.table.column` named directly, `>schema.table.column` named through a view's, CTE's or subquery's
 *   column that SQLite names after that table column (parse-select-user-types.ts collects them);
 * - `arms`: when its select has a set operation or the view a column list, per arm (the list is one) and per output
 *   column, the `schema.table` whose `*` gives the column, else `""`; the view reads only while the arms are as wide;
 * - `broken`: why it can no longer be read (3914 at a read, parse-select-from.ts).
 * PostgreSQL views keep none of them.
 */
export type ViewUse = "\u0001"

/** The `uses` and `arms` of a new view from its select's marked user types `Keys` and its `Arms`. */
export type JsqlViewBreaksOf<Keys, Arms extends readonly unknown[]> = (
	Keys extends `${ViewUse}${infer R}` ? R : never
) extends infer U
	? ([U] extends [never] ? {} : { uses: U }) &
			(Arms extends readonly [unknown, unknown, ...unknown[]]
				? [Exclude<ArmEntry<Arms>, "">] extends [never]
					? {}
					: { arms: Arms }
				: {})
	: never

type ArmEntry<Arms> = Arms extends readonly (infer A)[] ? (A extends readonly (infer E)[] ? E : never) : never

/** The `[name, relation]` pairs of every relation of the chain. */
type RelationPairs<Db extends JsqlDatabaseShape> = {
	[S in keyof Db["schemas"]]: JsqlSchemaRelationPairs<Db["schemas"][S]>
}[keyof Db["schemas"]]

/** One view (by name) whose `uses` meet `Match`, or `null`. */
type ViewUsing<Db extends JsqlDatabaseShape, Match extends string> =
	DialectFact<Db, "viewsFollowTables"> extends true
		? (
				RelationPairs<Db> extends infer P
					? P extends readonly [infer N, { kind: "view"; uses: infer U }]
						? [Extract<U, Match>] extends [never]
							? never
							: N
						: never
					: never
			) extends infer Names
			? [Names] extends [never]
				? null
				: LastOf<Names>
			: null
		: null

/** One member of the union `U` (`never` for none: `LastOf<never>` is not `never`). */
type OneOf<U> = [U] extends [never] ? never : LastOf<U>

/** SQLT-86: a view that reads column `Old` of `Tab` (`schema.table`) through a view, CTE or subquery (3912). */
export type JsqlViewBlockingRename<Db extends JsqlDatabaseShape, Tab extends string, Old extends string> = ViewUsing<
	Db,
	`>${Tab}.${Old}`
>

/** SQLT-86: a view that names column `Col` of `Tab` (`schema.table`) anywhere (3913). */
export type JsqlViewBlockingDrop<Db extends JsqlDatabaseShape, Tab extends string, Col extends string> = ViewUsing<
	Db,
	`${Tab}.${Col}` | `>${Tab}.${Col}`
>

/** What happened to the table `tab` (`schema.table`). */
type Change =
	| { kind: "column"; tab: string; old: string; new: string }
	| { kind: "table"; tab: string; new: string }
	| { kind: "add" | "drop"; tab: string }
	| { kind: "created"; tab: string; data: unknown }

/** SQLT-86: after RENAME COLUMN `Old` of `Tab` to `New`, the views name the new column. */
export type JsqlDbViewsUseColumn<
	Db extends JsqlDatabaseShape,
	Tab extends string,
	Old extends string,
	New extends string,
> = ViewsBroken<Db, { kind: "column"; tab: Tab; old: Old; new: New }>

/** SQLT-86: after RENAME TABLE `Tab` to `New` (both `schema.table`), the views name the new table. */
export type JsqlDbViewsUseTable<Db extends JsqlDatabaseShape, Tab extends string, New extends string> = ViewsBroken<
	Db,
	{ kind: "table"; tab: Tab; new: New }
>

/** SQLT-86: after ADD or DROP COLUMN of `Tab`, the arms with a `*` over it are one column wider or narrower. */
export type JsqlDbViewsWidth<
	Db extends JsqlDatabaseShape,
	Tab extends string,
	Kind extends "add" | "drop",
> = ViewsBroken<Db, { kind: Kind; tab: Tab }>

/**
 * SQLT-86, SCHEMA-Q6: after CREATE TABLE `Sch`.`Tab` of a name views still read (the table was dropped), a `*` over
 * it gives the new table's columns, and a view that names a column the new table lacks can no longer be read.
 */
export type JsqlDbViewsTableCreated<Db extends JsqlDatabaseShape, Sch extends string, Tab extends string> =
	JsqlDbGetData<Db, Sch, Tab> extends infer D extends { kind: "table" }
		? ViewsBroken<Db, { kind: "created"; tab: `${Sch}.${Tab}`; data: D }>
		: Db

/** The marks of a view a change can meet: its uses, and `*schema.table` of each `*` (in `follow` or `arms`). */
type Marks<V> =
	| (V extends { uses: infer U } ? U : never)
	| (V extends { arms: infer A } ? `*${ArmEntry<A> & string}` : never)
	| (V extends { follow: infer F } ? StarMark<F[keyof F]> : never)

type StarMark<R> = R extends { star: infer T extends string } ? `*${T}` : never

type Match<Ch extends Change> = Ch extends { kind: "column"; old: infer O extends string }
	? `${Ch["tab"]}.${O}`
	: Ch extends { kind: "add" | "drop" }
		? `*${Ch["tab"]}`
		: `${Ch["tab"]}.${string}` | `>${Ch["tab"]}.${string}` | `*${Ch["tab"]}`

/** The marks of every view (one walk; never in a chain whose views do not follow their tables). */
type AnyMarks<Db extends JsqlDatabaseShape> = {
	[S in keyof Db["schemas"]]: JsqlSchemaRelations<Db["schemas"][S]> extends infer Data
		? Data extends { kind: "view" }
			? Marks<Data>
			: never
		: never
}[keyof Db["schemas"]]

type ViewsBroken<Db extends JsqlDatabaseShape, Ch extends Change> =
	DialectFact<Db, "viewsFollowTables"> extends true
		? [Extract<AnyMarks<Db>, Match<Ch>>] extends [never]
			? Db
			: ReplaceProp<Db, "schemas", ChangedSchemas<Db["schemas"], Ch>> extends infer R extends JsqlDatabaseShape
				? R
				: Db
		: Db

/** #192: the new state is built from `[key, value]` pairs, as in jsql-view-follow.ts. */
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
		Sets[T] extends { kind: "view" }
			? [Extract<Marks<Sets[T]>, Match<Ch>>] extends [never]
				? Sets[T]
				: ViewChanged<Sets[T], Ch>
			: Sets[T],
	]
}[keyof Sets] extends infer E extends Pair
	? JsqlSchemaWithSets<Schema, ObjectOf<E>>
	: never

type ViewChanged<V, Ch extends Change> = Ch extends { kind: "column" | "table"; new: infer N extends string }
	? WithArms<WithUses<V, RenamedUses<V, Ch, N>>, Ch extends { kind: "table" } ? RenamedArms<V, Ch["tab"], N> : never>
	: Ch extends { kind: "add" | "drop" }
		? V extends { arms: infer A extends readonly unknown[] }
			? Rebroken<V, WidenedArms<A, Ch["tab"], Ch["kind"]>, never>
			: V
		: Ch extends { kind: "created"; data: infer D }
			? Recreated<V, Ch["tab"], D>
			: V

type WithUses<V, U> = [U] extends [never] ? V : ReplaceProp<V, "uses", U>

type WithArms<V, A> = [A] extends [never] ? V : ReplaceProp<V, "arms", A>

type RenamedUses<V, Ch extends Change, N extends string> = V extends { uses: infer U }
	? Ch extends { kind: "column"; old: infer O extends string }
		? U extends `${Ch["tab"]}.${O}`
			? `${Ch["tab"]}.${N}`
			: U
		: U extends `${infer Gt extends ">" | ""}${Ch["tab"]}.${infer C}`
			? `${Gt}${N}.${C}`
			: U
	: never

type RenamedArms<V, Tab extends string, N extends string> = V extends { arms: infer A extends readonly unknown[] }
	? { [I in keyof A]: { [J in keyof A[I]]: A[I][J] extends Tab ? N : A[I][J] } }
	: never

/** Each arm with a `*` over `Tab` one column wider (ADD) or narrower (DROP). */
type WidenedArms<A extends readonly unknown[], Tab extends string, K extends "add" | "drop"> = {
	[I in keyof A]: A[I] extends readonly string[]
		? Tab extends A[I][number]
			? K extends "add"
				? [...A[I], Tab]
				: WithoutOne<A[I], Tab>
			: A[I]
		: A[I]
}

/** Tail-recursive (#192). */
type WithoutOne<
	A extends readonly string[],
	X extends string,
	Acc extends readonly string[] = [],
> = A extends readonly [infer H extends string, ...infer R extends readonly string[]]
	? H extends X
		? [...Acc, ...R]
		: WithoutOne<R, X, [...Acc, H]>
	: Acc

/** Each arm with its `*` over `Tab` now giving `N` columns. */
type ExpandedArms<A extends readonly unknown[], Tab extends string, N extends readonly unknown[]> = {
	[I in keyof A]: A[I] extends readonly string[]
		? Tab extends A[I][number]
			? [...WithoutAll<A[I], Tab>, ...{ [J in keyof N]: Tab }]
			: A[I]
		: A[I]
}

type WithoutAll<
	A extends readonly string[],
	X extends string,
	Acc extends readonly string[] = [],
> = A extends readonly [infer H extends string, ...infer R extends readonly string[]]
	? WithoutAll<R, X, H extends X ? Acc : [...Acc, H]>
	: Acc

/** Why the arms `A` no longer read: the first arm whose width differs from the first one's. */
type WidthReason<A extends readonly unknown[]> = A extends readonly [
	infer F extends readonly unknown[],
	...infer R extends readonly unknown[],
]
	? Exclude<R[number], { length: F["length"] }> extends infer Odd
		? [Odd] extends [never]
			? never
			: `expected ${F["length"]} columns but got ${OneOf<Odd> extends { length: infer L extends number } ? L : 0}`
		: never
	: never

/**
 * The view with its new `arms` and its `broken` again: `Missing` (a name a re-created table lacks) first, else the
 * arms' width; a view whose arms match again loses a width `broken`.
 */
type Rebroken<V, A, Missing> =
	ReplaceProp<V, "arms", A> extends infer V2
		? (
				[Missing] extends [never] ? (A extends readonly unknown[] ? WidthReason<A> : never) : Missing
			) extends infer Why
			? [Why] extends [never]
				? V2 extends { broken: `expected ${string}` }
					? OmitProp<V2, "broken">
					: V2
				: ReplaceProp<V2, "broken", Why>
			: V2
		: V

/** CREATE TABLE of `Tab` again: `*` re-expands, `arms` widen, and a name the new table `D` lacks breaks the view. */
type Recreated<V, Tab extends string, D> = D extends {
	columns: infer DC extends Record<string, SqlTypeShape>
	order: infer DO extends readonly string[]
}
	? (
			V extends { uses: infer U }
				? U extends `${">" | ""}${Tab}.${infer C}`
					? C extends keyof DC
						? never
						: `no such column: ${C}`
					: never
				: never
		) extends infer Missing
		? Reexpanded<V, Tab, D, DC, DO> extends infer V2
			? V2 extends { arms: infer A extends readonly unknown[] }
				? Rebroken<V2, ExpandedArms<A, Tab, DO>, OneOf<Missing>>
				: [Missing] extends [never]
					? V2
					: ReplaceProp<V2, "broken", OneOf<Missing>>
			: V
		: V
	: V

/** The key a re-expanded column has until the view is named again (no column key holds a NUL). */
type NewKey<Col extends string> = `\u0000${Col}`

/**
 * The view's `*` columns of `Tab` replaced, at the place of the first, by the new table's columns (nullable where the
 * `*` was on the optional side of an outer join), then named again as SQLite does.
 */
type Reexpanded<
	V,
	Tab extends string,
	D,
	DC extends Record<string, SqlTypeShape>,
	DO extends readonly string[],
> = V extends {
	columns: infer C
	order: infer O extends readonly string[]
	lineage: infer L
	follow: infer F
}
	? StarKeys<F, Tab> extends infer Gone extends string
		? [Gone] extends [never]
			? V
			: (F[Gone & keyof F] extends { nullable: infer N extends boolean } ? N : false) extends infer N extends
						boolean
				? {
						[I in keyof DO]: [
							NewKey<DO[I]>,
							N extends true ? Nullable<DC[DO[I] & keyof DC]> : DC[DO[I] & keyof DC],
							DO[I] extends keyof Spelled<D> ? Spelled<D>[DO[I]] : DO[I],
						]
					}[number] extends infer New extends readonly [string, SqlTypeShape, unknown]
					? Spliced<O, Gone, { [I in keyof DO]: NewKey<DO[I]> }> extends infer O2 extends readonly string[]
						? JsqlViewSettled<
								ReplaceProp<
									ReplaceProp<
										ReplaceProp<
											ReplaceProp<
												WithoutKeys<V, Gone>,
												"columns",
												ObjectOf<Exclude<Own<C>, readonly [Gone, unknown]> | Two<New, 1>>
											>,
											"order",
											O2
										>,
										"lineage",
										ObjectOf<
											| Exclude<Own<L>, readonly [Gone, unknown]>
											| (New extends readonly [infer K, unknown, unknown]
													? [K, `${Tab}.${K extends NewKey<infer Col> ? Col : never}`]
													: never)
										>
									>,
									"follow",
									ObjectOf<
										| Exclude<Own<F>, readonly [Gone, unknown]>
										| (New extends readonly [infer K, unknown, unknown]
												? [K, StarRef<Tab, N>]
												: never)
									>
								>,
								O2,
								Two<New, 2>
							>
						: V
					: V
				: V
		: V
	: V

type Spelled<D> = D extends { spelled: infer S } ? S : {}

type Own<T> = { [P in keyof T]-?: [P, T[P]] }[keyof T]

type Two<New, I extends 1 | 2> = New extends readonly [infer K, infer T, infer S] ? [K, I extends 1 ? T : S] : never

type StarKeys<F, Tab extends string> = { [K in keyof F]-?: F[K] extends { star: Tab } ? K : never }[keyof F]

/** The view without the `spelled` and `bases` entries of the keys `K`. */
type WithoutKeys<V, K> = WithoutIn<WithoutIn<V, "spelled", K>, "bases", K>

type WithoutIn<V, P extends string, K> = V extends { [Q in P]: infer S }
	? ReplaceProp<V, P, ObjectOf<Exclude<Own<S>, readonly [K, unknown]>>>
	: V

/** `O` with the keys `Gone` out and `New` at the place of the first of them. Tail-recursive (#192). */
type Spliced<
	O extends readonly string[],
	Gone extends string,
	New extends readonly string[],
	Acc extends readonly string[] = [],
	Done extends boolean = false,
> = O extends readonly [infer H extends string, ...infer R extends readonly string[]]
	? H extends Gone
		? Spliced<R, Gone, New, Done extends true ? Acc : [...Acc, ...New], true>
		: Spliced<R, Gone, New, [...Acc, H], Done>
	: Acc
