/**
 * The built-in read-only tables of an engine (#255; SPEC-Q SQLT-Q-SYSTEM-TABLES, took A): rows of data read by the
 * FROM parser through the `systemTables` fact of {@link Dialects} (DLCT-4: no dialect name is compared). A user table
 * of the same name wins; writing to one is the plain unknown-table error, since only FROM looks here.
 */

import type { Nullable, SqlInteger, SqlText } from "./sql-type-shape.ts"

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
