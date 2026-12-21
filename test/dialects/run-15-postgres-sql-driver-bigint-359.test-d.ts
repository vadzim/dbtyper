// #359 Check RUN-15 (verification/runtime.md): postgresSqlDriver({ sql, bigint: true }) types a bigserial id as bigint,
// without `bigint` as string. (The docker half, the seeded rows of examples/typed-postgres, is that example's own test.)
import postgres from "postgres"

import { sqlMigrations } from "../../src/core/sql-database.ts"
import { postgresSqlDriver } from "../../src/postgres/index.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

const sql = postgres("postgres://skipped@127.0.0.1:1/skipped")
const ddl = `create table users (id bigserial primary key);`

const withBigint = sqlMigrations({ driver: postgresSqlDriver({ sql, bigint: true }) })
	.apply(ddl)
	.database()
const _big = await withBigint.query("select id from users")
expectType<typeof _big>(toBe<{ id: bigint }[]>())

const withPageSize = sqlMigrations({ driver: postgresSqlDriver({ sql, pageSize: 10 }) })
	.apply(ddl)
	.database()
const _plain = await withPageSize.query("select id from users")
expectType<typeof _plain>(toBe<{ id: string }[]>())
const _default = await sqlMigrations({ driver: postgresSqlDriver({ sql }) })
	.apply(ddl)
	.database()
	.query("select id from users")
expectType<typeof _default>(toBe<{ id: string }[]>())
