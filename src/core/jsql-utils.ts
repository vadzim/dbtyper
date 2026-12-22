import type { JsqlDatabaseShape, JsqlSchemaShape, JsqlDataShape, JsqlTypeShape } from "./jsql-shapes.ts"
import type { OmitProp, ReplaceProp } from "./type-utils.ts"
import type { SqlTypeShape } from "./sql-type-shape.ts"
import type { JsqlSchemaSetRelation } from "./jsql-sets.ts"

export type JsqlCreateSchema = {
	sets: {}
}

export type JsqlCreateTable<
	Columns extends Record<string, SqlTypeShape>,
	Facts extends Record<string, unknown> | null = null,
	Constraints extends Record<string, unknown> | null = null,
	Order extends readonly string[] = readonly string[],
	Spelled = {},
	PkColumns extends string = never,
	PkName extends string = never,
> = [PkColumns] extends [never]
	? {} extends Spelled
		? { kind: "table"; columns: Columns; column_facts: Facts; constraints: Constraints; order: Order }
		: {
				kind: "table"
				columns: Columns
				column_facts: Facts
				constraints: Constraints
				order: Order
				spelled: Spelled
			}
	: {} extends Spelled
		? {
				kind: "table"
				columns: Columns
				column_facts: Facts
				constraints: Constraints
				order: Order
				primary_key: { columns: PkColumns; name: PkName }
			}
		: {
				kind: "table"
				columns: Columns
				column_facts: Facts
				constraints: Constraints
				order: Order
				spelled: Spelled
				primary_key: { columns: PkColumns; name: PkName }
			}

/**
 * The PRIMARY KEY of a table (CORE-15, SEL-27): its columns (a union of keys) and its constraint name, which
 * `DROP CONSTRAINT` matches (PostgreSQL names an unnamed one `<table>_pkey`). A table without one has no field.
 */
export type JsqlPrimaryKey = { columns: string; name: string }

/** The PRIMARY KEY of a table shape, or `null`. */
export type JsqlTablePrimaryKey<Tbl> = Tbl extends { primary_key: infer P extends JsqlPrimaryKey } ? P : null

/** The table with PRIMARY KEY `Pk` (`null` removes it). */
export type JsqlTableWithPrimaryKey<Tbl, Pk extends JsqlPrimaryKey | null> = [Pk] extends [JsqlPrimaryKey]
	? ReplaceProp<Tbl, "primary_key", JsqlPrimaryKeyOf<Pk["columns"], Pk["name"]>>
	: Tbl extends { primary_key: unknown }
		? OmitProp<Tbl, "primary_key">
		: Tbl

/** A PRIMARY KEY of its parts (#192: an alias of its parts, see `ReplaceProp`). */
type JsqlPrimaryKeyOf<Columns extends string, Name extends string> = { columns: Columns; name: Name }

/** `ALTER TABLE … ADD [CONSTRAINT name] PRIMARY KEY` or `ADD COLUMN … PRIMARY KEY` (CORE-15): the table gets `Pk`. */
export type JsqlDbSetPrimaryKey<
	Db extends JsqlDatabaseShape,
	Sch extends string,
	Tab extends string,
	Pk extends JsqlPrimaryKey | null,
> =
	JsqlDbGetData<Db, Sch, Tab> extends infer Tbl extends JsqlDataShape
		? JsqlTableWithPrimaryKey<Tbl, Pk> extends infer T extends JsqlDataShape
			? JsqlDbReplaceData<Db, Sch, Tab, T>
			: Db
		: Db

/**
 * A SQLite table with a rowid: `rowid`, `oid` and `_rowid_` are selectable from it (SQLT-15). `Alias` is the name of
 * its INTEGER PRIMARY KEY column (SQLT-13), which is the result key of an unaliased `rowid` (SQLT-15).
 */
export type JsqlCreateRowidTable<
	Columns extends Record<string, SqlTypeShape>,
	Facts extends Record<string, unknown> | null = null,
	Alias extends string = never,
	Order extends readonly string[] = readonly string[],
	Spelled = {},
> = {
	kind: "table"
	columns: Columns
	column_facts: Facts
	constraints: null
	rowid_table: true
	order: Order
} & ([Alias] extends [never] ? {} : { rowid_alias: Alias }) &
	({} extends Spelled ? {} : { spelled: Spelled })

/**
 * A view; `UserTypes`: the domain and composite types it reads, keyed by themselves (TYPE-18, #207); `Lineage`: what
 * each column reads (SCHEMA-17, #315, src/core/jsql-view-lineage.ts); `Follow`: what SQLite renames or re-expands
 * (SQLT-84, src/core/jsql-view-follow.ts); `Breaks`: what SQLite rejects or cannot read after an ALTER (SQLT-86,
 * src/core/jsql-view-breaks.ts).
 */
export type JsqlCreateView<
	Columns extends Record<string, SqlTypeShape>,
	Order extends readonly string[] = readonly string[],
	Spelled = {},
	UserTypes = {},
	Lineage = {},
	Follow = {},
	Breaks = {},
> = Breaks &
	({} extends UserTypes
		? {} extends Spelled
			? { kind: "view"; columns: Columns; order: Order; lineage: Lineage }
			: { kind: "view"; columns: Columns; order: Order; spelled: Spelled; lineage: Lineage }
		: { kind: "view"; columns: Columns; order: Order; user_types: UserTypes; lineage: Lineage }) &
	({} extends Follow ? {} : { follow: Follow })

/** The result key of column `Key` of `Data`: its declared spelling in SQLite (SQLT-67, #151), else the key. */
export type JsqlColumnResultKey<Data, Key extends string> = Data extends { spelled: infer S }
	? Key extends keyof S
		? S[Key] & string
		: Key
	: Key

export type JsqlDbGetSchema<Db extends JsqlDatabaseShape, Sch extends string> = Sch extends keyof Db["schemas"]
	? Db["schemas"][Sch & keyof Db["schemas"]] & JsqlSchemaShape
	: null

type JsqlSchemaGetData<Schema extends JsqlSchemaShape | null, Tab extends string> = Schema extends JsqlSchemaShape
	? Tab extends keyof Schema["sets"]
		? Schema["sets"][Tab & keyof Schema["sets"]]
		: null
	: null

export type JsqlDbGetData<Db extends JsqlDatabaseShape, Sch extends string, Tab extends string> = JsqlSchemaGetData<
	JsqlDbGetSchema<Db, Sch>,
	Tab
>

type JsqlSchemaGetType<Schema extends JsqlSchemaShape | null, Tab extends string> = Schema extends JsqlSchemaShape
	? Tab extends keyof Schema["types"]
		? Schema["types"][Tab & keyof Schema["types"]]
		: null
	: null

export type JsqlDbGetType<Db extends JsqlDatabaseShape, Sch extends string, Tab extends string> = JsqlSchemaGetType<
	JsqlDbGetSchema<Db, Sch>,
	Tab
>

export type JsqlSchemaGetTable<Schema extends JsqlSchemaShape | null, Tab extends string> =
	JsqlSchemaGetData<Schema, Tab> extends infer T extends JsqlDataShape<"table"> ? T : null

export type JsqlDbGetTable<Db extends JsqlDatabaseShape, Sch extends string, Tab extends string> = JsqlSchemaGetTable<
	JsqlDbGetSchema<Db, Sch>,
	Tab
>

/** `Db` with the property `K` set to `V` (#192: never `Db & { … }` or `Omit<Db, …>`, which keep pointing at `Db`). */
export type JsqlDbSetProp<Db, K extends keyof JsqlDatabaseShape, V> =
	ReplaceProp<Db, K, V> extends infer R extends JsqlDatabaseShape ? R : never

/** `Db` without the properties `K` (#192: not `Omit`, see {@link JsqlDbSetProp}). */
export type JsqlDbOmitProps<Db, K extends keyof JsqlDatabaseShape> =
	OmitProp<Db, K> extends infer R extends JsqlDatabaseShape ? R : never

export type JsqlDbReplaceSchema<
	Db extends JsqlDatabaseShape,
	Name extends string,
	Schema extends JsqlSchemaShape | null,
> = (
	Schema extends null
		? ReplaceProp<Db, "schemas", OmitProp<Db["schemas"], Name>>
		: ReplaceProp<Db, "schemas", ReplaceProp<Db["schemas"], Name, Schema>>
) extends infer R extends JsqlDatabaseShape
	? R
	: never

export type JsqlSchemaReplaceData<
	Schema extends JsqlSchemaShape | null,
	Name extends string,
	Data extends JsqlDataShape | null,
> = Schema extends JsqlSchemaShape ? JsqlSchemaSetRelation<Schema, Name, Data> : null

export type JsqlDbReplaceData<
	Db extends JsqlDatabaseShape,
	Schema extends string,
	Name extends string,
	Data extends JsqlDataShape | null,
> = JsqlDbReplaceSchema<Db, Schema, JsqlSchemaReplaceData<JsqlDbGetSchema<Db, Schema>, Name, Data>>

type JsqlSchemaReplaceType<
	Schema extends JsqlSchemaShape | null,
	Name extends string,
	Type extends JsqlTypeShape | null,
> = Schema extends JsqlSchemaShape
	? Type extends null
		? ReplaceProp<Schema, "types", OmitProp<Schema["types"], Name>>
		: ReplaceProp<Schema, "types", ReplaceProp<Schema["types"], Name, Type>>
	: null

export type JsqlDbReplaceType<
	Db extends JsqlDatabaseShape,
	Schema extends string,
	Name extends string,
	Type extends JsqlTypeShape | null,
> = JsqlDbReplaceSchema<Db, Schema, JsqlSchemaReplaceType<JsqlDbGetSchema<Db, Schema>, Name, Type>>

type JsqlSchemaGetEnum<Schema extends JsqlSchemaShape | null, Name extends string> =
	JsqlSchemaGetType<Schema, Name> extends infer T ? (T extends { kind: "enum"; values: infer V } ? V : null) : null

export type JsqlDbGetEnum<Db extends JsqlDatabaseShape, Schema extends string, Name extends string> = JsqlSchemaGetEnum<
	JsqlDbGetSchema<Db, Schema>,
	Name
>

/**
 * A type of the chain by name (PGT-13, PGT-22): the schema given, else the default schema, else any schema.
 * #192: the result ends up in column types, so its object types must not name `Db` (an object type keeps every
 * type parameter its text names, and a column that keeps the state it was made in chains all the states).
 */
export type JsqlDbFindUserType<Db extends JsqlDatabaseShape, Schema extends string, Name extends string> =
	JsqlDbGetType<Db, Schema, Name> extends infer A
		? [A] extends [null]
			? JsqlDbGetType<Db, Db["defaultSchema"], Name> extends infer B
				? [B] extends [null]
					? FindTypeInAnySchema<Db, Name>
					: FoundUserType<Db["defaultSchema"], B>
				: never
			: FoundUserType<Schema, A>
		: never

type FoundUserType<Schema, Type> = { schema: Schema; type: Type }

type FindTypeInAnySchema<Db extends JsqlDatabaseShape, Name extends string> = {
	[S in keyof Db["schemas"] & string]: JsqlDbGetType<Db, S, Name> extends infer T
		? [T] extends [null]
			? never
			: FoundUserType<S, T>
		: never
}[keyof Db["schemas"] & string]

/** The labels of the enum `[name, schema]` (the arg of an enum shape) as a union, `unknown` when it is gone. */
export type JsqlEnumLabelUnion<Db, Arg> = [Db] extends [never]
	? unknown
	: Db extends JsqlDatabaseShape
		? Arg extends readonly [infer N extends string, infer S extends string]
			? JsqlDbGetEnum<Db, S, N> extends infer V extends readonly string[]
				? V[number]
				: unknown
			: unknown
		: unknown

type JsqlSchemaReplaceEnum<
	Schema extends JsqlSchemaShape | null,
	Name extends string,
	Values extends readonly string[] | null,
> = Values extends null
	? JsqlSchemaReplaceType<Schema, Name, null>
	: Values extends readonly string[]
		? JsqlSchemaReplaceType<Schema, Name, JsqlEnumType<Values>>
		: null

export type JsqlDbReplaceEnum<
	Db extends JsqlDatabaseShape,
	Schema extends string,
	Name extends string,
	Values extends readonly string[] | null,
> = JsqlDbReplaceSchema<Db, Schema, JsqlSchemaReplaceEnum<JsqlDbGetSchema<Db, Schema>, Name, Values>>

/** The schema state's enum and domain types (#192: aliases of their parts, see `ReplaceProp`). */
type JsqlEnumType<Values extends readonly string[]> = { kind: "enum"; values: Values }

export type JsqlDomainType<Base extends SqlTypeShape, NotNull extends boolean> = {
	kind: "domain"
	base: Base
	notNull: NotNull
}

/** TYPE-18, #179: column `Col` of the table has the domain or composite type `Decl` (`schema.name`). */
export type JsqlDbSetUserType<
	Db extends JsqlDatabaseShape,
	Sch extends string,
	Tab extends string,
	Col extends string,
	Decl extends string,
> =
	JsqlDbGetData<Db, Sch, Tab> extends infer Tbl extends JsqlDataShape
		? ReplaceProp<
				Tbl,
				"user_types",
				ReplaceProp<Tbl extends { user_types: infer U } ? U : {}, Col, Decl>
			> extends infer T extends JsqlDataShape
			? JsqlDbReplaceData<Db, Sch, Tab, T>
			: Db
		: Db

/**
 * #207 (item 4b): `ALTER COLUMN … TYPE` of column `Col`: its domain or composite type is now `Decl` (`schema.name`), or
 * it has none (`never`).
 */
export type JsqlDbChangeUserType<
	Db extends JsqlDatabaseShape,
	Sch extends string,
	Tab extends string,
	Col extends string,
	Decl extends string,
> = [Decl] extends [never]
	? JsqlDbGetData<Db, Sch, Tab> extends infer Tbl extends JsqlDataShape
		? Tbl extends { user_types: infer U }
			? Col extends keyof U
				? (
						[Exclude<keyof U, Col>] extends [never]
							? OmitProp<Tbl, "user_types">
							: ReplaceProp<Tbl, "user_types", OmitProp<U, Col>>
					) extends infer T extends JsqlDataShape
					? JsqlDbReplaceData<Db, Sch, Tab, T>
					: Db
				: Db
			: Db
		: Db
	: JsqlDbSetUserType<Db, Sch, Tab, Col, Decl>

export type { JsqlDataGetColumnType } from "./jsql-columns.ts"
export type {
	JsqlDbGetColumnType,
	JsqlDbReplaceColumn,
	JsqlDbRenameColumn,
	JsqlDbReplaceColumnType,
	JsqlDbReplaceColumnNullability,
	JsqlDbReplaceColumnDefault,
} from "./jsql-columns-db.ts"
export type {
	JsqlConstraintNames,
	JsqlConstraintRefs,
	JsqlConstraints,
	JsqlDbAddConstraintName,
	JsqlDbAddDefaultConstraint,
	JsqlDbDropConstraintName,
	JsqlDbSetConstraintColumns,
	JsqlSchemaConstraintNames,
	DefaultPrimaryKeyName,
} from "./jsql-constraints.ts"

export type {
	JsqlDbDropReferencingConstraints,
	JsqlDbDropTypeUsers,
	JsqlDbReferencingConstraints,
	JsqlDbRenameRefs,
	JsqlDbTypeColumnRefs,
	JsqlDbTypeInUse,
	JsqlTableConstraintsOn,
	UnqualifiedSchema,
} from "./jsql-type-refs.ts"
