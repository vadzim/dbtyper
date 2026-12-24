// dbtyper — package entry (published build). Internal modules import each other, not this file.
/// <reference path="../cache/index.d.ts" preserve="true" />

export {
	createDriver,
	sqlMigrations,
	migration,
	jsonType,
	parseJsonText,
	type DataBase,
	type SqlDriver,
	type CheckedSql,
	type QueryRow,
	type GetQueryError,
	type GetStreamError,
	type GetApplyError,
	type JsonText,
	type JsonValue,
	type Queryable,
	type Transaction,
} from "./core/sql-database.ts"

// Types an inferred public type can reach (#312): with `declaration: true`, a consumer's `export const db = …` emits a
// .d.ts that must name them through this entry (TS2883 otherwise). They describe the schema state; their shape is not
// a stable API, only their reachability is.
export type { SqlMigrations } from "./core/sql-migrations.ts"
export type { DataBaseAsync } from "./core/sql-database.ts" // a database without sync methods prints as this (SQLT-83)
export type { TransactionOf } from "./core/sql-database.ts" // the `tx` of a transaction prints as this (RUN-27)
export type { PostgresTransactionOptions, SqliteTransactionOptions } from "./core/transaction-options.ts"
export type { NonNull, SqlTypeOf } from "./core/sql-type-shape.ts"
export type { NotNullType } from "./parser/parse-create-table.ts"
export type { FromEntries, MergeRecords, ObjectOf } from "./core/type-utils.ts"
export type { SchemaOf, TypedSchemaOf } from "./core/jsql-sets.ts"
export type { FlattenedJsqlDatabase } from "./core/flattened-database.ts"
// The type-level schema cache (CACHE-2): the file `dbtyper cache` writes names these, and the generator reads a chain's
// record through `CacheRecordsOf`; the shipped file is empty.
export type { CacheRecordsOf } from "./core/schema-cache.ts"
export type { JsqlConstraints } from "./core/jsql-constraints.ts"
export type { JsqlCreateRowidTable, JsqlCreateView, JsqlDomainType } from "./core/jsql-utils.ts"
export type { JsqlColumnFactsOf } from "./core/jsql-add-column.ts"
export type { ViewColumn, ViewColumnOf } from "./core/jsql-view-lineage.ts" // a view column's reads, follow and base (#419)
export type {
	ColumnMark,
	TableMark,
	ThroughMark,
	UsingAnyMark,
	UsingMark,
	ViewReadMark,
} from "./core/jsql-view-reads.ts" // a SQLite view's `uses` (#432)

// RUN-61, ERR-Q5: the error type `GetQueryError` yields, to read a code and message.
export type { DbtyperError } from "./dbtyper-error.ts"

export type { SqlFunctionDeclarations } from "./core/sql-functions.ts"
