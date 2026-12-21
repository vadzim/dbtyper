// #372: a derived table whose query starts with WITH is read like every other parenthesized query (#281)
import { sqlMigrations, type GetQueryError } from "../../../src/core/sql-database.ts"
import { mockDriver } from "../../test-utils/test-databases.ts"
import { expectType, toBe } from "../../test-utils/type-test-utils.ts"
import type { DbtyperError } from "../../../src/dbtyper-error.ts"

const db = sqlMigrations({ driver: mockDriver })
	.apply(`create table users (id text not null, name text not null);`)
	.database()

const _rows = await db.query(`select d.n from (with c as (select name as n from users) select n from c) d`)
expectType<typeof _rows>(toBe<Array<{ n: string }>>())

const _recursive = await db.query(
	`select d.x from (with recursive c(x) as (select 1 union all select x + 1 from c where x < 3) select x from c) as d`,
)
expectType<typeof _recursive>(toBe<Array<{ x: number }>>())

// a query that is no SELECT stays 1102 (SEL-19)
const _notQuery = `select 1 from ( from users ) as x` as const
expectType<GetQueryError<typeof db, typeof _notQuery>>(toBe<DbtyperError<1102, "Expected SELECT in derived table">>())

// the CTE's alias is still required
const _noAlias = `select 1 from (with c as (select 1 as a) select a from c)` as const
expectType<GetQueryError<typeof db, typeof _noAlias>>(toBe<DbtyperError<1113, "Expected alias after derived table">>())
