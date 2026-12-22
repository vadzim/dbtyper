// SEL-19 (#417), written before the feature (METHOD 6.5); skipped (the `.skip.ts` name keeps it out of
// tsconfig.test.json) until #417 builds it: rename it to `.test-d.ts` then. Check of SEL-19 in verification/select.md.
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
