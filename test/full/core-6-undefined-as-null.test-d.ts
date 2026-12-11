// CORE-6, CORE-Q12 (#333): where null is accepted, undefined is too on a driver that binds undefined as NULL
// (better-sqlite3, node:sqlite: verified by running; pg too, postgres.js throws UNDEFINED_VALUE), else 2509.
import { sqlMigrations, type GetQueryError } from "../../src/core/sql-database.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"
import { mockDriver, sqliteDriver } from "../test-utils/test-databases.ts"
import { nodeSqliteDriver } from "../../src/sqlite/index.ts"
import type { DbtyperError } from "../../src/dbtyper-error.ts"

declare const nodeHandle: { prepare(sql: string): unknown }
const ddl = `create table users (id integer not null, name text not null, email text);`
const stmt = `update users set email = :e where id = :id` as const

// Check CORE-6: on a driver that binds undefined as NULL the call is accepted
const lite = sqlMigrations({ driver: sqliteDriver }).apply(ddl).database()
await lite.query(stmt, { e: undefined as string | undefined, id: 1 })
const liteNode = sqlMigrations({ driver: nodeSqliteDriver(nodeHandle) })
	.apply(ddl)
	.database()
await liteNode.query(stmt, { e: undefined as string | undefined, id: 1 })

// ... on a driver that rejects undefined (postgres.js), the same call is 2509
const pg = sqlMigrations({ driver: mockDriver }).apply(ddl).database()
// @ts-expect-error
await pg.query(stmt, { e: undefined as string | undefined, id: 1 })
expectType<GetQueryError<typeof pg, typeof stmt, { e: string | undefined; id: number }>>(
	toBe<
		DbtyperError<
			2509,
			"Incompatible value type for parameter :e (null is not accepted here; pass a value of the SQL type, or write IS NULL in the SQL)"
		>
	>(),
)

// undefined only where null is accepted: a NOT NULL column stays an error on the accepting driver
const nn = `update users set name = :n where id = :id` as const
// @ts-expect-error
await lite.query(nn, { n: undefined as string | undefined, id: 1 })
// @ts-expect-error
await lite.query(stmt, { e: undefined as number | undefined, id: 1 })
