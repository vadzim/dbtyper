// #247: `CREATE VIEW v AS (SELECT …)` with a parenthesized query is typed as without the parentheses (as #157 does
// for a statement); SQLite has no such form.
import { sqlMigrations, type GetApplyError } from "../../src/core/sql-database.ts"
import { mockDriver, sqliteMockDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"
import type { ErrorCode } from "../test-utils/error-test-utils.ts"

const pg = sqlMigrations({ driver: mockDriver })
	.apply(
		`create table t (id int primary key, name text);
		 create view v as (select id, name from t);
		 create view w (n) as (select id from t) union (select id from t);
		 create or replace view v as (select id, name from t where id > 0);`,
	)
	.database()
const _v = await pg.query(`select id, name from v`)
expectType<typeof _v>(toBe<Array<{ id: number; name: string | null }>>())
const _w = await pg.query(`select n from w`)
expectType<typeof _w>(toBe<Array<{ n: number }>>())

// DSEL-5: SQLite rejects `AS (` ("near \"(\": syntax error"), so it is the other-dialect error there
const _lite = sqlMigrations({ driver: sqliteMockDriver }).apply(`create table t (id integer primary key, name text);`)
type Code<S extends string> = ErrorCode<GetApplyError<typeof _lite, S>>
expectType<Code<`create view v as (select id, name from t);`>>(toBe<1900>())
