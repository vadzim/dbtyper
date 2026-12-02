// SEL-43: a FROM list of comma-separated items, each comma a CROSS JOIN; on PostgreSQL a JOIN after a comma item
// sees its own join chain only. SEL-45: a CTE body sees the CTEs before it.
import { sqlMigrations, type GetQueryError } from "../../src/core/sql-database.ts"
import type { DbtyperError } from "../../src/dbtyper-error.ts"
import { mockDriver, sqliteMockDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

type Code<E> = E extends DbtyperError<infer C, string> ? C : E

const ddl = `create table users (id integer not null, name text not null);
	create table orders (id integer not null, user_id integer not null, total integer not null);
	create table posts (id integer not null, user_id integer not null, title text)`
const pg = sqlMigrations({ driver: mockDriver }).apply(ddl).database()
const lite = sqlMigrations({ driver: sqliteMockDriver }).apply(ddl).database()

// Check SEL-43, both dialects
const _pg1 = await pg.query(`select u.name, o.total from users u, orders o where o.user_id = u.id;`)
expectType<typeof _pg1>(toBe<{ name: string; total: number }[]>())
const _lite1 = await lite.query(`select u.name, o.total from users u, orders o where o.user_id = u.id;`)
expectType<typeof _lite1>(toBe<{ name: string; total: number }[]>())
const _pg2 = await pg.query(`select u.name, t.n from users u, (select count(*) as n from orders) t;`)
expectType<typeof _pg2>(toBe<{ name: string; n: string }[]>())
const _lite2 = await lite.query(`select u.name, t.n from users u, (select count(*) as n from orders) t;`)
expectType<typeof _lite2>(toBe<{ name: string; n: number }[]>())
expectType<Code<GetQueryError<typeof pg, `select * from users, orders;`>>>(toBe<3401>())
expectType<Code<GetQueryError<typeof lite, `select * from users, orders;`>>>(toBe<3401>())
expectType<Code<GetQueryError<typeof pg, `select id from users, orders;`>>>(toBe<3404>())
expectType<Code<GetQueryError<typeof lite, `select id from users, orders;`>>>(toBe<3404>())
// three items, a join inside a group, unqualified columns
const _pg3 = await pg.query(
	`select name, total, p.title from users u, orders o join posts p on p.user_id = o.user_id, posts q where q.id = u.id`,
)
expectType<typeof _pg3>(toBe<{ name: string; total: number; title: string | null }[]>())
// PostgreSQL: a JOIN after a comma sees its own group only
expectType<Code<GetQueryError<typeof pg, `select u.name from users u, orders o join posts p on p.user_id = u.id;`>>>(
	toBe<2307>(),
)
// SQLite: the comma is a join of equal rank, the ON sees every item to its left
const _lite3 = await lite.query(`select u.name from users u, orders o join posts p on p.user_id = u.id;`)
expectType<typeof _lite3>(toBe<{ name: string }[]>())
// a LEFT JOIN in a later group makes only its own side nullable
const _pg4 = await pg.query(`select u.name, p.id as pid from orders o, users u left join posts p on p.user_id = u.id`)
expectType<typeof _pg4>(toBe<{ name: string; pid: number | null }[]>())

// Check SEL-45, both dialects
const _pg5 = await pg.query(
	`with a as (select id, name from users), b as (select id from a where name = 'x') select id from b;`,
)
expectType<typeof _pg5>(toBe<{ id: number }[]>())
const _lite5 = await lite.query(
	`with a as (select id, name from users), b as (select id from a where name = 'x') select id from b;`,
)
expectType<typeof _lite5>(toBe<{ id: number }[]>())
// a later CTE: PostgreSQL 2200. SQLite accepts it, but the single-pass parser cannot read a CTE body twice
// (monad checker): 2200 there too for now (SPEC-Q SEL-45, #262 remainder)
expectType<GetQueryError<typeof pg, `with b as (select id from a), a as (select id from users) select id from b;`>>(
	toBe<DbtyperError<2200, "Unknown table a in FROM">>(),
)
expectType<GetQueryError<typeof lite, `with b as (select id from a), a as (select id from users) select id from b;`>>(
	toBe<DbtyperError<2200, "Unknown table a in FROM">>(),
)
// circular: 2200 in both
expectType<Code<GetQueryError<typeof pg, `with a as (select id from b), b as (select id from a) select id from a;`>>>(
	toBe<2200>(),
)
expectType<Code<GetQueryError<typeof lite, `with a as (select id from b), b as (select id from a) select id from a;`>>>(
	toBe<2200>(),
)
// PostgreSQL: a data-modifying CTE read by a later one (PGT-26)
const _pg7 = await pg.query(
	`with d as (delete from orders where total = 0 returning user_id), n as (select count(*) as c from d) select c from n;`,
)
expectType<typeof _pg7>(toBe<{ c: string }[]>())
