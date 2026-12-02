// #303: PGT-26 on track A. A data-modifying CTE without RETURNING contributes no columns: reading it is 2200
// (PostgreSQL: "WITH query does not have a RETURNING clause"); `(DELETE FROM t)` without WHERE ends at `)`.
import { sqlMigrations, type GetQueryError } from "../../src/core/sql-database.ts"
import type { DbtyperError } from "../../src/dbtyper-error.ts"
import { postgresSqlDriver } from "../../src/postgres/index.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

type Code<E> = E extends DbtyperError<infer C, string> ? C : E

const db = sqlMigrations({ driver: postgresSqlDriver({ sql: undefined as never }) })
	.apply(`create table users (id integer primary key, name text not null);`)
	.apply(`create table orders (id integer primary key, total integer not null);`)
	.apply(`create table u (id integer primary key, code text not null);`)
	.database()
type Err<Q extends string> = Code<GetQueryError<typeof db, Q>>

// PGT-26 Check: without RETURNING it is allowed and contributes no columns
const _other = await db.query(`with d as (delete from orders where total = 0) select id from users`)
expectType<typeof _other>(toBe<{ id: number }[]>())
const _noWhere = await db.query(`with d as (delete from orders) select id from users`)
expectType<typeof _noWhere>(toBe<{ id: number }[]>())
// PGT-26 Check: reading it is 2200
expectType<Err<`with d as (delete from orders where total = 0) select * from d`>>(toBe<2200>())
expectType<Err<`with d as (delete from u) select * from d`>>(toBe<2200>())
expectType<Err<`with d as (update u set code = 'x') select id from d`>>(toBe<2200>())
expectType<Err<`with d as (insert into u (id, code) values (1, 'a')) select * from d`>>(toBe<2200>())
expectType<Err<`with d as (insert into u (id, code) select id, name from users) select 1 from users join d on true`>>(
	toBe<2200>(),
)
// PGT-26: with RETURNING it is readable
const _readable = await db.query(`with d as (delete from u where id = 1 returning id) select * from d`)
expectType<typeof _readable>(toBe<{ id: number }[]>())
const _readable2 = await db.query(`with d as (delete from u returning id) select id from d`)
expectType<typeof _readable2>(toBe<{ id: number }[]>())
