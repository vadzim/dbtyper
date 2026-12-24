import type { JsqlDataShape, JsqlColumnFactsEntry } from "./jsql-shapes.ts"
import type { OmitProp, ReplaceProp } from "./type-utils.ts"
import type { SqlTypeShape, SqlTypeOf, NonNull } from "./sql-type-shape.ts"

export type JsqlDataGetColumnType<Data extends JsqlDataShape | null, Col extends string> = Data extends JsqlDataShape
	? Col extends keyof Data["columns"]
		? Data["columns"][Col & keyof Data["columns"]]
		: null
	: null

/** `Names` without `Name`. Tail-recursive (#192): the depth must not grow with the width of the table. */
export type WithoutName<
	Names extends readonly string[],
	Name extends string,
	Acc extends readonly string[] = [],
> = Names extends readonly [infer H extends string, ...infer R extends readonly string[]]
	? WithoutName<R, Name, H extends Name ? Acc : [...Acc, H]>
	: Acc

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
