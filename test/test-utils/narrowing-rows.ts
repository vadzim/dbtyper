// Shared helpers of the CORE-25/26/27/29/32 narrowing Check tests: rows of a query in both dialects.
import { sqlMigrations } from "../../src/core/sql-database.ts"
import type { JsqlDatabaseShape } from "../../src/core/jsql-shapes.ts"
import type { DriverConfig, ParamsDriverConfig } from "../../src/core/sql-driver.ts"
import type { QueryReturnType } from "../../src/core/sql-query-types.ts"
import type { EmptyExpressionParams } from "../../src/parser/parse-expression-ast.ts"
import { mockDriver, sqliteMockDriver } from "./test-databases.ts"

const ddl = `
create table users (id integer not null default 0, name text not null, email text);
create table posts (id integer not null, user_id integer not null, title text);
create table tags (post_id integer, label text);
`
export const pgDb = sqlMigrations({ driver: mockDriver }).apply(ddl).database()
export const liteDb = sqlMigrations({ driver: sqliteMockDriver }).apply(ddl).database()

export type Rows<D, S extends string> = D extends {
	__db(): infer Db extends JsqlDatabaseShape
	__config(): infer Config extends DriverConfig
}
	? QueryReturnType<ParamsDriverConfig<Config, null>, Db, S, EmptyExpressionParams>
	: never
export type PgRows<S extends string> = Rows<typeof pgDb, S>
export type LiteRows<S extends string> = Rows<typeof liteDb, S>
/** The rows of `S` in PostgreSQL and in SQLite (`number` is both dialects' integer here). */
export type Both<S extends string> = [PgRows<S>, LiteRows<S>]
/** The same row type in both dialects. */
export type Same<T> = [T, T]
