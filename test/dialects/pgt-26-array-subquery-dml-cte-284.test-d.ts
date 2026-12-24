// #284: two statement shapes were accepted but typed `unknown` (P-11: never `unknown` instead of the row type).
// 1. PostgreSQL `ARRAY(subquery)`: an array of the subquery's one column (non-null: no rows give an empty array).
// 2. PGT-26: a data-modifying CTE without RETURNING before UPDATE / INSERT / DELETE / SELECT.
import { sqlMigrations, type GetQueryError } from "../../src/core/sql-database.ts"
import type { DbtyperError } from "../../src/dbtyper-error.ts"
import { postgresSqlDriver } from "../../src/postgres/index.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

type Code<E> = E extends DbtyperError<infer C, string> ? C : E

const db = sqlMigrations({ driver: postgresSqlDriver({ sql: undefined as never }) })
	.apply(`create table t (id integer primary key, a integer, roles text[] not null);`)
	.apply(`create table u (id integer primary key, b text);`)
	.database()

// --- #284 ARRAY(subquery) ---------------------------------------------------------------------------------------------
const _a1 = await db.query(
	`update t set roles = array(select distinct unnest(:r::text[])) where id = :id returning *`,
	{ r: ["x"], id: 1 },
)
expectType<typeof _a1>(toBe<{ id: number; a: number | null; roles: readonly string[] }[]>())
const _a2 = await db.query(`select array(select b from u) as bs, array(select id from u order by id) as ids`)
expectType<typeof _a2>(toBe<{ bs: readonly (string | null)[]; ids: readonly number[] }[]>())
const _a3 = await db.query(`select id from t where roles = array(select b from u where b is not null)`)
expectType<typeof _a3>(toBe<{ id: number }[]>())
// one column only (FN-56: 3104, the scalar subquery's 3100 is its own); ARRAY( needs a subquery
expectType<Code<GetQueryError<typeof db, `select array(select id, b from u) as x`>>>(toBe<3104>())
expectType<Code<GetQueryError<typeof db, `select array(1) as x`>>>(toBe<1101>())

// --- PGT-26 (#284): a data-modifying CTE without RETURNING -------------------------------------------------------------
const _c1 = await db.query(`with x as (update u set b = 'z' where id = 1) update t set a = 2 where id = 1 returning id`)
expectType<typeof _c1>(toBe<{ id: number }[]>())
const _c2 = await db.query(
	`with x as (update u set b = 'z' where id = 1) insert into t (id, roles) values (1, '{}') returning id`,
)
expectType<typeof _c2>(toBe<{ id: number }[]>())
const _c3 = await db.query(`with x as (delete from u where id = 1) select 1 as a`)
expectType<typeof _c3>(toBe<{ a: number }[]>())
const _c4 = await db.query(`with x as (update u set b = 'z') delete from t where id = 1 returning a`)
expectType<typeof _c4>(toBe<{ a: number | null }[]>())
const _c5 = await db.query(`with x as (update u set b = 'z' returning b) select b from x`)
expectType<typeof _c5>(toBe<{ b: string | null }[]>())
