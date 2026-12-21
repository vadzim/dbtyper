// #372: a derived table with WITH keeps the errors of a derived table
import { sqlMigrations, type GetQueryError } from "../../../src/core/sql-database.ts"
import { mockDriver } from "../../test-utils/test-databases.ts"
import { expectType, toBe } from "../../test-utils/type-test-utils.ts"
import type { DbtyperError } from "../../../src/dbtyper-error.ts"

const _db = sqlMigrations({ driver: mockDriver })
	.apply(`create table users (id text not null, name text not null);`)
	.database()

// a query that is no SELECT stays 1102
const _notQuery = `select 1 from ( from users ) as x` as const
expectType<GetQueryError<typeof _db, typeof _notQuery>>(toBe<DbtyperError<1102, "Expected SELECT in derived table">>())

// the alias is still required after a WITH query
const _noAlias = `select 1 from (with c as (select 1 as a) select a from c)` as const
expectType<GetQueryError<typeof _db, typeof _noAlias>>(toBe<DbtyperError<1113, "Expected alias after derived table">>())
