// #372: a derived table whose query starts with WITH is read like every other parenthesized query (#281), in both
// dialects; it keeps the errors of a derived table.
import { sqlMigrations, type GetQueryError } from "../../src/core/sql-database.ts"
import type { DbtyperError } from "../../src/dbtyper-error.ts"
import { mockDriver, sqliteMockDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

const schema = `create table users (id text not null, name text not null);`
const pg = sqlMigrations({ driver: mockDriver }).apply(schema).database()
const lite = sqlMigrations({ driver: sqliteMockDriver }).apply(schema).database()

const withQuery = `select d.n from (with c as (select name as n from users) select n from c) d` as const
const _pgRows = await pg.query(withQuery)
expectType<typeof _pgRows>(toBe<Array<{ n: string }>>())
const _liteRows = await lite.query(withQuery)
expectType<typeof _liteRows>(toBe<Array<{ n: string }>>())

const _recursive = await pg.query(
	`select d.x from (with recursive c(x) as (select 1 union all select x + 1 from c where x < 3) select x from c) as d`,
)
expectType<typeof _recursive>(toBe<Array<{ x: number }>>())

// a query that is no SELECT stays 1102
const _notQuery = `select 1 from ( from users ) as x` as const
expectType<GetQueryError<typeof pg, typeof _notQuery>>(toBe<DbtyperError<1102, "Expected SELECT in derived table">>())

// the alias is still required after a WITH query
const _noAlias = `select 1 from (with c as (select 1 as a) select a from c)` as const
expectType<GetQueryError<typeof pg, typeof _noAlias>>(toBe<DbtyperError<1113, "Expected alias after derived table">>())
