// #300, SEL-46 (replaces SEL-5; SEL-Q12 A): a bare `*` may stand anywhere in the select list, next to other items and
// more than once; a name it repeats is 3410, `*` without FROM is 3401 and over joins stays 3401. Error 3400 is gone.
import { sqlMigrations, type GetQueryError } from "../../src/core/sql-database.ts"
import type { DbtyperError, Errors } from "../../src/dbtyper-error.ts"
import { postgresSqlDriver } from "../../src/postgres/index.ts"
import { sqliteDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

type Code<E> = E extends DbtyperError<infer C, string> ? C : E

const schema = `create table users (id integer primary key, name text not null);
create table orders (id integer primary key, user_id integer not null, total integer not null);`
const pg = sqlMigrations({ driver: postgresSqlDriver({ sql: undefined as never }) })
	.apply(schema)
	.database()
const lt = sqlMigrations({ driver: sqliteDriver }).apply(schema).database()

// PostgreSQL
const _p1 = await pg.query(`select *, lower(name) as l from users`)
expectType<typeof _p1>(toBe<{ id: number; name: string; l: string }[]>())
const _p2 = await pg.query(`select count(*) over () as total, * from users`)
expectType<typeof _p2>(toBe<{ total: string; id: number; name: string }[]>())
const _p3 = await pg.query(`with c as (select id from users) select *, id + 1 as n from c`)
expectType<typeof _p3>(toBe<{ id: number; n: number }[]>())
const _p4 = await pg.query(`select *, x * 2 as y from (select id as x from users) d`)
expectType<typeof _p4>(toBe<{ x: number; y: number }[]>())
const _p5 = await pg.query(`select 1 as a, *, 2 as b from users`)
expectType<typeof _p5>(toBe<{ a: number; id: number; name: string; b: number }[]>())
// the star of a subquery reads the FROM item of its own level
const _p6 = await pg.query(`select id, (select max(n) from (select *, 1 as n from orders) o) as m from users`)
expectType<typeof _p6>(toBe<{ id: number; m: number | null }[]>())
expectType<Code<GetQueryError<typeof pg, `select *, id from users`>>>(toBe<3410>())
expectType<Code<GetQueryError<typeof pg, `select *, * from users`>>>(toBe<3410>())
expectType<Code<GetQueryError<typeof pg, `select *, users.* from users`>>>(toBe<3410>())
expectType<Code<GetQueryError<typeof pg, `select *, 1 from users`>>>(toBe<3402>())
expectType<
	Code<GetQueryError<typeof pg, `select *, orders.total from users join orders on users.id = orders.user_id`>>
>(toBe<3401>())
expectType<Code<GetQueryError<typeof pg, `select *, 1 as one`>>>(toBe<3401>())
expectType<Code<GetQueryError<typeof pg, `select 1 as one, *`>>>(toBe<3401>())
expectType<Code<GetQueryError<typeof pg, `select *`>>>(toBe<3401>())

// SQLite
const _s1 = await lt.query(`select *, lower(name) as l from users`)
expectType<typeof _s1>(toBe<{ id: number; name: string; l: string }[]>())
const _s2 = await lt.query(`select count(*) over () as total, * from users`)
expectType<typeof _s2>(toBe<{ total: number; id: number; name: string }[]>())
const _s3 = await lt.query(`with c as (select id from users) select *, id + 1 as n from c`)
expectType<typeof _s3>(toBe<{ id: number; n: number }[]>())
const _s4 = await lt.query(`select *, x * 2 as y from (select id as x from users) d`)
expectType<typeof _s4>(toBe<{ x: number; y: number }[]>())
expectType<Code<GetQueryError<typeof lt, `select *, id from users`>>>(toBe<3410>())
expectType<Code<GetQueryError<typeof lt, `select *, * from users`>>>(toBe<3410>())
expectType<Code<GetQueryError<typeof lt, `select *, users.* from users`>>>(toBe<3410>())
// SQLite keys an unaliased expression by its text (SQLT-28), so no alias is needed (3402 is PostgreSQL's)
const _s5 = await lt.query(`select *, 1 from users`)
expectType<typeof _s5>(toBe<{ id: number; name: string; "1": number }[]>())
expectType<
	Code<GetQueryError<typeof lt, `select *, orders.total from users join orders on users.id = orders.user_id`>>
>(toBe<3401>())
expectType<Code<GetQueryError<typeof lt, `select *, 1 as one`>>>(toBe<3401>())

// 3400 is OBSOLETE: no live code of that number
expectType<"OBSOLETE_3400_SELECT_STAR_MUST_BE_THE_ONLY_PROJECTION_IN_THE_LIST" extends keyof Errors ? true : false>(
	toBe<true>(),
)

// SEL-46 / SEL-27 review fix: a bare `*` next to an aggregate or GROUP BY follows the grouped-select rule (3403),
// except when the GROUP BY keys cover every column it yields (the table's primary key counts).
expectType<Code<GetQueryError<typeof pg, `select *, count(*) as c from users`>>>(toBe<3403>())
expectType<Code<GetQueryError<typeof pg, `select *, sum(id) as s from users group by name`>>>(toBe<3403>())
expectType<Code<GetQueryError<typeof pg, `select *, max(id) from users having true`>>>(toBe<3403>())
expectType<Code<GetQueryError<typeof pg, `select users.*, count(*) as c from users`>>>(toBe<3403>())
const _g1 = await pg.query(`select *, count(*) as c from users group by id`)
expectType<typeof _g1>(toBe<{ id: number; name: string; c: string }[]>())
const _g2 = await pg.query(`select u.*, count(*) as c from users u group by u.id`)
expectType<typeof _g2>(toBe<{ id: number; name: string; c: string }[]>())
const _g3 = await pg.query(`select * from users group by id, name`)
expectType<typeof _g3>(toBe<{ id: number; name: string }[]>())
