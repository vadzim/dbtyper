import type { JsqlDataShape, JsqlColumnFactsEntry } from "./jsql-shapes.ts"
import type { OmitProp, ReplaceProp } from "./type-utils.ts"
import type { SqlTypeShape, SqlTypeOf, NonNull } from "./sql-type-shape.ts"
import type { JsqlConstraints, JsqlConstraintRefs, JsqlTableWithPrimaryKey } from "./jsql-utils.ts"

export type JsqlDataGetColumnType<Data extends JsqlDataShape | null, Col extends string> = Data extends JsqlDataShape
	? Col extends keyof Data["columns"]
		? Data["columns"][Col & keyof Data["columns"]]
		: null
	: null

export type JsqlTableReplaceColumn<
	Table extends JsqlDataShape<"table"> | null,
	Col extends string,
	Column extends JsqlColumnShape | SqlTypeShape | null,
	Spelling extends string = never,
> =
	Table extends JsqlDataShape<"table">
		? WithColumnOrder<Table, Col, Column extends null ? true : false, Spelling> extends infer T extends
				JsqlDataShape<"table">
			? JsqlTableReplaceColumnData<T, Col, Column>
			: null
		: null

type JsqlTableReplaceColumnData<
	Table extends JsqlDataShape<"table">,
	Col extends string,
	Column extends JsqlColumnShape | SqlTypeShape | null,
> = Column extends JsqlColumnFactsEntry & { type: SqlTypeShape }
	? ReplaceProp<
			ReplaceProp<Table, "columns", ReplaceProp<Table["columns"], Col, Column["type"]>>,
			"column_facts",
			ReplaceProp<
				Table["column_facts"] extends Record<string, unknown> ? Table["column_facts"] : {},
				Col,
				OmitProp<Column, "type">
			>
		>
	: Column extends SqlTypeShape
		? ReplaceProp<Table, "columns", ReplaceProp<Table["columns"], Col, Column>>
		: ReplaceProp<
				ReplaceProp<Table, "columns", OmitProp<Table["columns"], Col>>,
				"column_facts",
				OmitProp<Table["column_facts"], Col>
			>

/** `Names` without `Name`. Tail-recursive (#192): the depth must not grow with the width of the table. */
export type WithoutName<
	Names extends readonly string[],
	Name extends string,
	Acc extends readonly string[] = [],
> = Names extends readonly [infer H extends string, ...infer R extends readonly string[]]
	? WithoutName<R, Name, H extends Name ? Acc : [...Acc, H]>
	: Acc

/**
 * #150, #151: the table with its declaration order (a new column goes last, a dropped one leaves) and SQLite spellings
 * updated for a change of `Col`; the columns themselves are changed after. A table without `order` (built by hand in
 * low-level tests) and without spellings is returned as it is.
 */
type WithColumnOrder<
	Old extends JsqlDataShape<"table">,
	Col extends string,
	Removing extends boolean,
	Spelling extends string,
> = Old extends { order: infer O extends readonly string[] }
	? Removing extends true
		? WithoutUserTypes<
				WithoutColumnConstraints<
					WithoutPkColumn<
						WithSpelling<ReplaceProp<Old, "order", WithoutName<O, Col>>, Old, Col, never>,
						Old,
						Col
					>,
					Old,
					Col
				>,
				Old,
				Col
			>
		: Col extends keyof Old["columns"]
			? Old
			: WithSpelling<ReplaceProp<Old, "order", [...O, Col]>, Old, Col, Spelling>
	: Old

/**
 * A dropped column takes the PRIMARY KEY it is part of with it (PostgreSQL drops the constraint; CORE-15). `Col` may be
 * a union (several columns dropped at once, TYPE-18 CASCADE).
 */
type WithoutPkColumn<T, Old, Col extends string> = Old extends { primary_key: { columns: infer C } }
	? [Extract<Col, C>] extends [never]
		? T
		: JsqlTableWithPrimaryKey<T, null>
	: T

/**
 * PostgreSQL drops the table's constraints that involve a dropped column, with or without CASCADE (#179): a named
 * constraint whose columns (`constraints.columns`) include `Col` leaves `names` and `columns`.
 */
type WithoutColumnConstraints<T, Old, Col extends string> = Old extends {
	constraints: { names: infer N extends string; columns: infer M }
}
	? { [K in keyof M]: [Extract<Col, M[K]>] extends [never] ? never : K }[keyof M] extends infer Gone extends string
		? [Gone] extends [never]
			? T
			: ReplaceProp<
					T,
					"constraints",
					JsqlConstraints<Exclude<N, Gone>, OmitProp<M, Gone>, OmitProp<JsqlConstraintRefs<Old>, Gone>>
				>
		: T
	: T

/** A dropped column leaves `user_types` (TYPE-18, #179). */
type WithoutUserTypes<T, Old, Col extends string> = Old extends { user_types: infer U }
	? [Extract<Col, keyof U>] extends [never]
		? T
		: ReplaceProp<T, "user_types", OmitProp<U, Col>>
	: T

/** Sets (or, with `never`, drops) the declared spelling of `Col`; tables with no spellings stay without the field. */
type WithSpelling<T, Old, Col extends string, Spelling extends string> = [Spelling] extends [never]
	? Old extends { spelled: infer S }
		? [Extract<Col, keyof S>] extends [never]
			? T
			: ReplaceProp<T, "spelled", OmitProp<S, Col>>
		: T
	: ReplaceProp<T, "spelled", ReplaceProp<Old extends { spelled: infer S } ? S : {}, Col, Spelling>>

export type JsqlTableReplaceColumnType<
	Table extends JsqlDataShape<"table"> | null,
	Col extends string,
	SqlType extends SqlTypeShape,
> =
	Table extends JsqlDataShape<"table">
		? Col extends keyof Table["columns"]
			? // `ALTER COLUMN … TYPE` keeps NOT NULL (PGT-19)
				ReplaceProp<
					Table,
					"columns",
					ReplaceProp<
						Table["columns"],
						Col,
						Table["columns"][Col] extends { nullable: false } ? NonNull<SqlType> : SqlType
					>
				>
			: null
		: null

/** The column's own type changes with NOT NULL (SET NOT NULL, a primary key added later: PGT-19), and the fact is kept for INSERT. */
export type JsqlTableReplaceColumnNullability<
	Table extends JsqlDataShape<"table"> | null,
	Col extends string,
	Nullability extends "not_null" | "nullable" | null,
> =
	JsqlTableReplaceColumnNullabilityFact<Table, Col, Nullability> extends infer T extends JsqlDataShape<"table">
		? Nullability extends "not_null" | "nullable"
			? ReplaceProp<
					T,
					"columns",
					ReplaceProp<
						T["columns"],
						Col,
						T["columns"][Col & keyof T["columns"]] extends infer Ty extends SqlTypeShape
							? SqlTypeOf<Ty["type"], Ty["arg"], Nullability extends "not_null" ? false : true>
							: never
					>
				>
			: T
		: null

type JsqlTableReplaceColumnNullabilityFact<
	Table extends JsqlDataShape<"table"> | null,
	Col extends string,
	Nullability extends "not_null" | "nullable" | null,
> =
	Table extends JsqlDataShape<"table">
		? Col extends keyof Table["columns"]
			? ReplaceProp<
					Table,
					"column_facts",
					Nullability extends null
						? Table["column_facts"] extends infer Facts
							? Facts extends Record<string, unknown>
								? ReplaceProp<Facts, Col, OmitProp<Facts[Col & keyof Facts], "nullability">>
								: Facts
							: Table["column_facts"]
						: ReplaceProp<
								Table["column_facts"] extends Record<string, unknown> ? Table["column_facts"] : {},
								Col,
								ReplaceProp<
									Table["column_facts"] extends Record<string, unknown>
										? Col extends keyof Table["column_facts"]
											? Table["column_facts"][Col & keyof Table["column_facts"]]
											: {}
										: {},
									"nullability",
									Nullability
								>
							>
				>
			: null
		: null

export type JsqlTableReplaceColumnDefault<
	Table extends JsqlDataShape<"table"> | null,
	Col extends string,
	HasDefault extends true | null,
> =
	Table extends JsqlDataShape<"table">
		? Col extends keyof Table["columns"]
			? ReplaceProp<
					Table,
					"column_facts",
					HasDefault extends null
						? Table["column_facts"] extends infer Facts
							? Facts extends Record<string, unknown>
								? ReplaceProp<Facts, Col, OmitProp<Facts[Col & keyof Facts], "default">>
								: Facts
							: Table["column_facts"]
						: ReplaceProp<
								Table["column_facts"] extends Record<string, unknown> ? Table["column_facts"] : {},
								Col,
								ReplaceProp<
									Table["column_facts"] extends Record<string, unknown>
										? Col extends keyof Table["column_facts"]
											? Table["column_facts"][Col & keyof Table["column_facts"]]
											: {}
										: {},
									"default",
									HasDefault
								>
							>
				>
			: null
		: null

export type JsqlColumnShape = JsqlColumnFactsEntry & { type: SqlTypeShape }

/**
 * TYPE-18 CASCADE, #179: the table without the columns `Cols` (a union), as DROP COLUMN leaves it: order, spellings,
 * primary key and the constraints that involve them go too.
 */
export type JsqlTableDropColumns<Table, Cols extends string> =
	Table extends JsqlDataShape<"table">
		? [Cols] extends [never]
			? Table
			: JsqlTableReplaceColumn<Table, Cols, null> extends infer T extends JsqlDataShape<"table">
				? T
				: Table
		: Table
