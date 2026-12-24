// SEL-19 (#417): derived table without alias on SQLite (dialect fact `unaliasedDerived`). Check of SEL-19 in verification/select.md.
import { sqlMigrations, type GetQueryError } from "../../src/core/sql-database.ts"
import type { DbtyperError } from "../../src/dbtyper-error.ts"
import { mockDriver, sqliteMockDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

const schema = `create table users (id integer not null, name text not null);`
const _pg = sqlMigrations({ driver: mockDriver }).apply(schema).database()
const lite = sqlMigrations({ driver: sqliteMockDriver }).apply(schema).database()

const query = `select a from (select id as a from users)` as const

// Check SEL-19: SQLite: the alias may be left out, the column is reached unqualified
const _liteRows = await lite.query(query)
expectType<typeof _liteRows>(toBe<Array<{ a: number }>>())

// Check SEL-19: PostgreSQL: the same query is error 1113 (alias required)
expectType<GetQueryError<typeof _pg, typeof query>>(toBe<DbtyperError<1113, "Expected alias after derived table">>())

// SEL-19 (#417), my own additions: an unaliased derived table joined with a table, and two of them
const joinQ = `select a, name from (select id as a from users) join users on users.id = a` as const
const _joined = await lite.query(joinQ)
expectType<typeof _joined>(toBe<Array<{ a: number; name: string }>>())
const twoQ = `select a, b from (select id as a from users) cross join (select name as b from users)` as const
const _two = await lite.query(twoQ)
expectType<typeof _two>(toBe<Array<{ a: number; b: string }>>())
