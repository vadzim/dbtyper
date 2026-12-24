import type { SqlTypeShape } from "./sql-type-shape.ts"

export type JsqlDatabaseShape = {
	defaultSchema: string
	schemas: unknown
	/** The dialect of the chain (DSEL-1), when it is not PostgreSQL: see `DialectFact` (src/core/dialect.ts). */
	dialect?: string
	/** FN-36: the `functions` map in the internal catalog shape (`FunctionSignatures`, src/core/sql-functions.ts). */
	functionMap?: object
	/** FN-47: the functions `CREATE FUNCTION` declared, in the same shape; the map wins per name (FN-53). */
	functions?: object
	/** PGT-55: the extensions `CREATE EXTENSION` made known (a union of names; only `vector`); absent without any. */
	extensions?: string
	/** Constraint names seen while a CREATE TABLE is parsed (PGT-25); never in a finished state. */
	pendingConstraints?: string
	/** Set while the INSERT / UPDATE / DELETE of a data-modifying CTE is parsed: it ends at `)` (PGT-26). */
	cteDml?: true
	/** SQLite: declared spellings of the columns of the CREATE TABLE / ADD COLUMN being parsed (SQLT-67); never in a finished state. */
	pendingSpelled?: Record<string, string>
	/** The name of the CREATE TABLE's named table PRIMARY KEY constraint (CORE-15); never in a finished state. */
	pendingPkName?: string
	/** The columns of the CREATE TABLE's named constraints, name -> union (#179); never in a finished state. */
	pendingConstraintColumns?: unknown
	/** The columns each FOREIGN KEY of the CREATE TABLE references, name -> union (#207); never in a finished state. */
	pendingConstraintRefs?: unknown
	/** The name of the CREATE TABLE's named table constraint being parsed (#179); never in a finished state. */
	pendingTableConstraint?: string
	/** The CREATE TABLE's columns of a domain or composite type, name -> `schema.type` (#179); never in a finished state. */
	pendingUserTypes?: Record<string, string>
	/** PGT-63: the generated tsvector expressions of the CREATE TABLE, `[column, tokens at the (]`, typed at the `)`; never in a finished state. */
	pendingGenerated?: readonly (readonly [string, unknown])[]
	/** Set while the SELECT of a CREATE VIEW is parsed: the result names the user types it reads (#207); never in a finished state. */
	pendingView?: true
	/**
	 * SQLT-84, #426: set with `pendingView` where views follow their tables (SQLite): the view's text from its select
	 * on; its names then keep their place (`NameMark`, src/core/jsql-view-text.ts). Never in a finished state.
	 */
	viewFrom?: string
	/**
	 * SQLT-84, #437, #441: set with `pendingView` while the select list of a SQLite view, or of a view with a column
	 * list (both dialects), is resolved: a repeated output name is no CORE-11 error there (SQLite names it
	 * `<name>:1`; a column list renames it), and the select keeps each column's own type (`view_types`). Taken off for
	 * every nested query (`ParseInnerSelect`), which keeps CORE-11. Never in a finished state.
	 */
	viewOwnNames?: true
	/** Set while the SELECT of an `INSERT … SELECT` is parsed: the columns match by position, so no output name is needed (#166). */
	positionalSelect?: true
	/** JSON-9: the `jsonTypes` declarations of the chain, `JsonDecl` per key (src/core/json-types.ts); absent without `jsonTypes`. */
	json_types?: unknown
}

export type JsqlSchemaShape = {
	/** Named relations in the schema (base tables and views). */
	sets: unknown
	/** Named types in the schema (enums, etc.). */
	types?: unknown
}

export type JsqlTypeShape =
	| {
			kind: "enum"
			/** Enum values in order. */
			values: readonly string[]
	  }
	| {
			kind: "domain"
			/** The base type, already resolved (PGT-22). */
			base: SqlTypeShape
			/** The domain says NOT NULL: columns of it are NOT NULL. */
			notNull: boolean
	  }
	| {
			/** `CREATE TYPE t AS (…)` (PGT-15): no TypeScript mapping; its attributes are not typed. */
			kind: "composite"
	  }

export type JsqlDataShape<Kind extends "table" | "view" = "table" | "view"> = {
	kind: Kind
	/** SQL types per column as SqlTypeShape objects. */
	columns: Record<string, SqlTypeShape>
	column_facts?: unknown
	constraints?: unknown
	/** The column keys in declaration order (SCHEMA-10): INSERT without a column list, `*` (#150). */
	order?: unknown
	/** SQLite: the declared spelling of each column whose key (lower case) differs from it; the result key (SQLT-67, #151). */
	spelled?: unknown
	/** The PRIMARY KEY, `JsqlPrimaryKey` (src/core/jsql-utils.ts): columns and constraint name (CORE-15, SEL-27). */
	primary_key?: unknown
	/** SQLite: the names of the table's indexes, a union (`CREATE INDEX`, for `INDEXED BY`; src/parser/parse-index.ts, SQLT-74). */
	indexes?: unknown
	/** The columns of a domain or composite type: name -> `schema.type` (TYPE-18, #179); absent when none. */
	user_types?: unknown
	/** A partitioned table: the partitions as a tuple of `schema.table` (PGT-49); absent when it has none. */
	partitions?: unknown
	/** A partition: its parent as `schema.table` (PGT-49). */
	partition_of?: unknown
	/** A partitioned table: the columns its key reads, a union (PGT-49, error 3218). */
	partition_key?: unknown
	/**
	 * A view: per column, a `ViewColumn` of what it reads (SCHEMA-17), what SQLite renames or re-expands for it
	 * (SQLT-84) and the base of a `name:n` name (#408); src/core/jsql-view-lineage.ts, #419.
	 */
	view_columns?: unknown
	/** A SQLite view: the table columns its SQL names, `>` when through a view, CTE or subquery (SQLT-86, src/core/jsql-view-breaks.ts). */
	uses?: unknown
	/** A SQLite view with a column list or a set operation: its arm lists, per arm the table of each `*` column (SQLT-86). */
	arms?: unknown
	/** A SQLite view: the sources a DROP removed and no CREATE gave back (SQLT-86, #427). */
	gone?: unknown
	/** A SQLite view: `[source, column]` of each name it uses that a source created again lacks (SQLT-86, #427). */
	lacks?: unknown
	/** A SQLite view an accepted ALTER broke: why it can no longer be read (SQLT-86, 3914). */
	broken?: unknown
	/** A SQLite view broken by anything but its own column list: SQLite's reason, which blocks later ALTERs (3915, #422). */
	blocks?: unknown
	/** SQLite: an FTS5 table (`CREATE VIRTUAL TABLE … USING fts5`, SQLT-57): the name of its table-name column (SQLT-58). */
	fts5?: unknown
}

export type JsqlColumnFactsEntry = {
	default?: true | undefined
	check?: true | undefined
	generated?: true | { mode: "stored" | "virtual" } | undefined
	/** `GENERATED ALWAYS AS IDENTITY`: `generated` too, but writable with OVERRIDING (PGT-25). */
	identity?: true | undefined
	nullability?: "not_null" | "nullable" | undefined
}

type JsqlReturningResult = {
	returning: Record<string, SqlTypeShape> | null
}

/** Type-level result of a parsed `SELECT` (DB state unchanged). */
export type JsqlSelectStatementResult = JsqlReturningResult & {
	kind: "select"
	returning: Record<string, SqlTypeShape>
}

/** Type-level result of a parsed `INSERT` (DB state unchanged in this model). */
export type JsqlInsertStatementResult = JsqlReturningResult & {
	kind: "insert"
	table: string
	schema: string
	columns: readonly string[]
	/** Set when `ON CONFLICT … DO UPDATE SET …` is parsed (assigned column names only). */
	on_conflict_update_set_columns?: readonly string[]
}

/** Type-level result of a parsed `UPDATE` (DB state unchanged in this model). */
export type JsqlUpdateStatementResult = {
	kind: "update"
	table: string
	schema: string
	/** Column names that appeared in `SET` (each assignment is type-checked). */
	set_columns: readonly string[]
}

/** `T` when it is a database state, else `Db` (the state an operation that gave no database leaves). */
export type AsDb<T, Db extends JsqlDatabaseShape> = T extends JsqlDatabaseShape ? T : Db
