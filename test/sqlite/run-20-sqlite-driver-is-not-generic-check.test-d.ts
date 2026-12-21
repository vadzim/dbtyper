// Check RUN-20: `const d: SqlDriver<SqliteDriver> = betterSqlite3Driver(db)` is a compile error.
import type Database from "better-sqlite3"
import type { SqlDriver } from "../../src/core/sql-database.ts"
import { betterSqlite3Driver, type SqliteDriver } from "../../src/sqlite/index.ts"

declare const db: Database.Database
// @ts-expect-error RUN-20: the driver value is not assignable to SqlDriver<SqliteDriver>
export const d: SqlDriver<SqliteDriver> = betterSqlite3Driver(db)
