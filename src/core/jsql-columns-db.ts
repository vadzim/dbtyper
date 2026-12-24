import type { JsqlDatabaseShape, JsqlDataShape, JsqlSchemaShape } from "./jsql-shapes.ts"
import type { SqlTypeShape } from "./sql-type-shape.ts"
import type {
	JsqlDbGetSchema,
	JsqlDbOmitProps,
	JsqlDbReplaceSchema,
	JsqlSchemaGetTable,
	JsqlSchemaReplaceData,
} from "./jsql-utils.ts"
import type {
	JsqlDataGetColumnType,
	JsqlTableReplaceColumnType,
	JsqlTableReplaceColumnNullability,
	JsqlTableReplaceColumnDefault,
} from "./jsql-columns.ts"
import type { JsqlTableDropColumns, JsqlTableRenameColumn } from "./jsql-table-rewrite.ts"

type JsqlSchemaGetColumnType<
	Schema extends JsqlSchemaShape | null,
	Tab extends string,
	Col extends string,
> = JsqlDataGetColumnType<JsqlSchemaGetTable<Schema, Tab>, Col>

type JsqlSchemaReplaceColumnType<
	Schema extends JsqlSchemaShape | null,
	Tab extends string,
	Col extends string,
	SqlType extends SqlTypeShape,
> = JsqlSchemaReplaceData<Schema, Tab, JsqlTableReplaceColumnType<JsqlSchemaGetTable<Schema, Tab>, Col, SqlType>>

type JsqlSchemaReplaceColumnNullability<
	Schema extends JsqlSchemaShape | null,
	Tab extends string,
	Col extends string,
	Nullability extends "not_null" | "nullable" | null,
> =
	JsqlTableReplaceColumnNullability<JsqlSchemaGetTable<Schema, Tab>, Col, Nullability> extends infer T extends
		JsqlDataShape | null
		? JsqlSchemaReplaceData<Schema, Tab, T>
		: never

type JsqlSchemaReplaceColumnDefault<
	Schema extends JsqlSchemaShape | null,
	Tab extends string,
	Col extends string,
	HasDefault extends true | null,
> = JsqlSchemaReplaceData<Schema, Tab, JsqlTableReplaceColumnDefault<JsqlSchemaGetTable<Schema, Tab>, Col, HasDefault>>

export type JsqlDbGetColumnType<
	Db extends JsqlDatabaseShape,
	Sch extends string,
	Tab extends string,
	Name extends string,
> = JsqlSchemaGetColumnType<JsqlDbGetSchema<Db, Sch>, Tab, Name>

/** `ALTER TABLE … DROP COLUMN` (#444: one pass, `JsqlTableDropColumns`); a pending SQLite spelling is cleared. */
export type JsqlDbDropColumn<
	Db extends JsqlDatabaseShape,
	Sch extends string,
	Tab extends string,
	Col extends string,
> = JsqlDbReplaceSchema<
	WithoutPendingSpelled<Db>,
	Sch,
	JsqlSchemaReplaceData<
		JsqlDbGetSchema<Db, Sch>,
		Tab,
		JsqlTableDropColumns<JsqlSchemaGetTable<JsqlDbGetSchema<Db, Sch>, Tab>, Col>
	>
>

type WithoutPendingSpelled<Db extends JsqlDatabaseShape> = Db extends { pendingSpelled: unknown }
	? JsqlDbOmitProps<Db, "pendingSpelled">
	: Db

/** `ALTER TABLE … RENAME COLUMN Old TO New` (#150: the column keeps its place); `Spelling`: the new name as written (SQLite). */
export type JsqlDbRenameColumn<
	Db extends JsqlDatabaseShape,
	Sch extends string,
	Tab extends string,
	Old extends string,
	New extends string,
	Spelling extends string = never,
> = JsqlDbReplaceSchema<
	Db,
	Sch,
	JsqlSchemaReplaceData<
		JsqlDbGetSchema<Db, Sch>,
		Tab,
		JsqlTableRenameColumn<JsqlSchemaGetTable<JsqlDbGetSchema<Db, Sch>, Tab>, Old, New, Spelling>
	>
>

export type JsqlDbReplaceColumnType<
	Db extends JsqlDatabaseShape,
	Sch extends string,
	Tab extends string,
	Name extends string,
	SqlType extends SqlTypeShape,
> = JsqlDbReplaceSchema<Db, Sch, JsqlSchemaReplaceColumnType<JsqlDbGetSchema<Db, Sch>, Tab, Name, SqlType>>

export type JsqlDbReplaceColumnNullability<
	Db extends JsqlDatabaseShape,
	Sch extends string,
	Tab extends string,
	Name extends string,
	Nullability extends "not_null" | "nullable" | null,
> = JsqlDbReplaceSchema<Db, Sch, JsqlSchemaReplaceColumnNullability<JsqlDbGetSchema<Db, Sch>, Tab, Name, Nullability>>

export type JsqlDbReplaceColumnDefault<
	Db extends JsqlDatabaseShape,
	Sch extends string,
	Tab extends string,
	Name extends string,
	HasDefault extends true | null,
> = JsqlDbReplaceSchema<Db, Sch, JsqlSchemaReplaceColumnDefault<JsqlDbGetSchema<Db, Sch>, Tab, Name, HasDefault>>
