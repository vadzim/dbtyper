// SEL-44: PostgreSQL locking clauses FOR UPDATE / NO KEY UPDATE / SHARE / KEY SHARE [OF …] [NOWAIT | SKIP LOCKED]
// never change the row type; 3418 with GROUP BY, HAVING, DISTINCT, aggregates, windows, set operations; 1126 malformed.
// SEL-34: they come after ORDER BY, before or after paging. SQLT-53: on SQLite every locking clause is 1900.
import { sqlMigrations, type GetQueryError } from "../../src/core/sql-database.ts"
import type { DbtyperError } from "../../src/dbtyper-error.ts"
import { mockDriver, sqliteMockDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

type Code<E> = E extends DbtyperError<infer C, string> ? C : E

const ddl = `create table users (id integer not null, name text not null);
	create table orders (id integer not null, user_id integer not null, total integer not null)`
const pg = sqlMigrations({ driver: mockDriver }).apply(ddl).database()
const _lite = sqlMigrations({ driver: sqliteMockDriver }).apply(ddl).database()
type Ids = { id: number }[]

// Check SEL-44
const _a = await pg.query(`select id from users where id = 1 for update;`)
expectType<typeof _a>(toBe<Ids>())
const _b = await pg.query(`select id from users order by id limit 10 for no key update skip locked;`)
expectType<typeof _b>(toBe<Ids>())
const _c = await pg.query(`select id from users for share nowait limit 1;`)
expectType<typeof _c>(toBe<Ids>())
const _d = await pg.query(`select u.id from users u join orders o on o.user_id = u.id for update of u nowait;`)
expectType<typeof _d>(toBe<Ids>())
const _e = await pg.query(`select u.id from users u join orders o on o.user_id = u.id for update of u, o for share;`)
expectType<typeof _e>(toBe<Ids>())
expectType<
	GetQueryError<typeof pg, `select u.id from users u join orders o on o.user_id = u.id for update of orders;`>
>(toBe<DbtyperError<2200, "Unknown table orders in FOR UPDATE OF">>())
const _f = await pg.query(
	`with j as (select id from orders where total > 0 limit 5 for update skip locked) select id from j;`,
)
expectType<typeof _f>(toBe<Ids>())
const _g = await pg.query(`select id from users where id in (select user_id from orders for key share);`)
expectType<typeof _g>(toBe<Ids>())
const _h = await pg.query(`select t.id from (select id from users for update) t;`)
expectType<typeof _h>(toBe<Ids>())
expectType<GetQueryError<typeof pg, `select user_id, count(*) as c from orders group by user_id for update;`>>(
	toBe<DbtyperError<3418, "FOR UPDATE is not allowed with GROUP BY">>(),
)
expectType<GetQueryError<typeof pg, `select distinct name from users for update;`>>(
	toBe<DbtyperError<3418, "FOR UPDATE is not allowed with DISTINCT">>(),
)
expectType<Code<GetQueryError<typeof pg, `select id from users for update union select id from orders;`>>>(toBe<3418>())
expectType<GetQueryError<typeof pg, `select id from users union select id from orders for update;`>>(
	toBe<DbtyperError<3418, "FOR UPDATE is not allowed with UNION/INTERSECT/EXCEPT">>(),
)
expectType<
	Code<GetQueryError<typeof pg, `select user_id from orders group by user_id having count(*) > 1 for update;`>>
>(toBe<3418>())
expectType<GetQueryError<typeof pg, `select count(*) as n from orders for share;`>>(
	toBe<DbtyperError<3418, "FOR SHARE is not allowed with aggregate functions">>(),
)
expectType<GetQueryError<typeof pg, `select id, row_number() over () as r from users for update;`>>(
	toBe<DbtyperError<3418, "FOR UPDATE is not allowed with window functions">>(),
)
expectType<GetQueryError<typeof pg, `select id from users for update of ghost;`>>(
	toBe<DbtyperError<2200, "Unknown table ghost in FOR UPDATE OF">>(),
)
expectType<GetQueryError<typeof pg, `select id from users for share skip;`>>(
	toBe<DbtyperError<1126, "Expected LOCKED after SKIP">>(),
)
expectType<GetQueryError<typeof pg, `select id from users for;`>>(
	toBe<DbtyperError<1126, "Expected UPDATE, NO KEY UPDATE, SHARE or KEY SHARE after FOR">>(),
)
expectType<GetQueryError<typeof pg, `select id from users for update of;`>>(
	toBe<DbtyperError<1126, "Expected a table name after OF">>(),
)

// Check SEL-34
const _i = await pg.query(`select id from users where id = 1 order by id limit 1 for update;`)
expectType<typeof _i>(toBe<Ids>())

// Check SQLT-53
expectType<GetQueryError<typeof _lite, `select id from users for update`>>(
	toBe<
		DbtyperError<1900, "FOR UPDATE is PostgreSQL-only; this database is SQLite. SQLite has no row locks: omit it">
	>(),
)
expectType<Code<GetQueryError<typeof _lite, `select id from users for no key update`>>>(toBe<1900>())
