/**
 * The built-in read-only tables of an engine (#255; SPEC-Q SQLT-Q-SYSTEM-TABLES, took A): rows of data read by the
 * FROM parser through the `systemTables` fact of {@link Dialects} (DLCT-4: no dialect name is compared). A user table
 * of the same name wins; writing to one is the plain unknown-table error, since only FROM looks here.
 * `systemSchemas` (#364): built-in schemas whose views are read schema-qualified only and which no statement may
 * change (PostgreSQL's `information_schema`, PGT-65…PGT-68; parser side: src/parser/builtin-schema.ts).
 */

import type { Nullable, SqlInteger, SqlText, SqlType } from "./sql-type-shape.ts"

/** The columns of SQLite's schema table (https://www.sqlite.org/schematab.html). */
type SqliteSchemaTable = {
	type: SqlText
	name: SqlText
	tbl_name: SqlText
	rootpage: SqlInteger
	sql: Nullable<SqlText>
}

/** SQLite: the schema table under its four names (`sqlite_schema` is the newer name of `sqlite_master`). */
export type SqliteSystemTables = {
	sqlite_master: SqliteSchemaTable
	sqlite_schema: SqliteSchemaTable
	sqlite_temp_master: SqliteSchemaTable
	sqlite_temp_schema: SqliteSchemaTable
}

/** A string column of an information_schema view: `sql_identifier`, `character_data`, `yes_or_no` (PGT-65, PGT-Q22). */
type IsText = SqlType<"varchar">
/** `cardinal_number`, a domain over `integer`: the driver returns a JS number (PGT-65). */
type IsNumber = SqlInteger
type IsTextNull = Nullable<IsText>
type IsNumberNull = Nullable<IsNumber>

/**
 * PGT-65, PGT-66: `information_schema.tables` in PostgreSQL's column order (14–17); non-null where the view definition
 * never gives NULL (PGT-Q21 A).
 */
type InformationSchemaTables = {
	table_catalog: IsText
	table_schema: IsText
	table_name: IsText
	table_type: IsText
	self_referencing_column_name: IsTextNull
	reference_generation: IsTextNull
	user_defined_type_catalog: IsTextNull
	user_defined_type_schema: IsTextNull
	user_defined_type_name: IsTextNull
	is_insertable_into: IsText
	is_typed: IsText
	commit_action: IsTextNull
}

/** PGT-65, PGT-66: `information_schema.columns` (44 columns). */
type InformationSchemaColumns = {
	table_catalog: IsText
	table_schema: IsText
	table_name: IsText
	column_name: IsText
	ordinal_position: IsNumber
	column_default: IsTextNull
	is_nullable: IsText
	data_type: IsText
	character_maximum_length: IsNumberNull
	character_octet_length: IsNumberNull
	numeric_precision: IsNumberNull
	numeric_precision_radix: IsNumberNull
	numeric_scale: IsNumberNull
	datetime_precision: IsNumberNull
	interval_type: IsTextNull
	interval_precision: IsNumberNull
	character_set_catalog: IsTextNull
	character_set_schema: IsTextNull
	character_set_name: IsTextNull
	collation_catalog: IsTextNull
	collation_schema: IsTextNull
	collation_name: IsTextNull
	domain_catalog: IsTextNull
	domain_schema: IsTextNull
	domain_name: IsTextNull
	udt_catalog: IsText
	udt_schema: IsText
	udt_name: IsText
	scope_catalog: IsTextNull
	scope_schema: IsTextNull
	scope_name: IsTextNull
	maximum_cardinality: IsNumberNull
	dtd_identifier: IsText
	is_self_referencing: IsText
	is_identity: IsText
	identity_generation: IsTextNull
	identity_start: IsTextNull
	identity_increment: IsTextNull
	identity_maximum: IsTextNull
	identity_minimum: IsTextNull
	identity_cycle: IsTextNull
	is_generated: IsText
	generation_expression: IsTextNull
	is_updatable: IsText
}

/** PGT-65, PGT-66: `information_schema.schemata`. */
type InformationSchemaSchemata = {
	catalog_name: IsText
	schema_name: IsText
	schema_owner: IsText
	default_character_set_catalog: IsTextNull
	default_character_set_schema: IsTextNull
	default_character_set_name: IsTextNull
	sql_path: IsTextNull
}

/** PostgreSQL: the typed views of `information_schema` (PGT-Q20 A); its other views are 2200 (PGT-68). */
export type PostgresSystemSchemas = {
	information_schema: {
		tables: InformationSchemaTables
		columns: InformationSchemaColumns
		schemata: InformationSchemaSchemata
	}
}
