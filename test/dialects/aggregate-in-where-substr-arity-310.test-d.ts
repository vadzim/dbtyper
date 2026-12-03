// #310: an aggregate in WHERE or JOIN ON is an error in both engines (PostgreSQL: "aggregate functions are not allowed
// in WHERE"; SQLite: "misuse of aggregate"); HAVING and a subquery may hold one. substr() takes 2 or 3 arguments
// (PGT-28, SQLT-44; an argument count the engine rejects is a compile error).
import { sqlMigrations, type GetQueryError } from "../../src/core/sql-database.ts"
import type { DbtyperError } from "../../src/dbtyper-error.ts"
import { mockDriver, sqliteDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

const schema = `create table t (id integer primary key, name text not null, n integer);
create table u (id integer primary key, t_id integer not null);`
const pg = sqlMigrations({ driver: mockDriver }).apply(schema).database()
const lite = sqlMigrations({ driver: sqliteDriver }).apply(schema).database()

const inWhere = `select id from t where count(*) > 1` as const
expectType<GetQueryError<typeof pg, typeof inWhere>>(
	toBe<DbtyperError<3420, "Aggregate functions are not allowed in WHERE">>(),
)
expectType<GetQueryError<typeof lite, typeof inWhere>>(
	toBe<DbtyperError<3420, "Aggregate functions are not allowed in WHERE">>(),
)
// @ts-expect-error: 3420
pg.query(inWhere)
// @ts-expect-error: 3420
lite.query(inWhere)
const _nested = `select id from t where n > 0 and (sum(n) + 1) > 2` as const
expectType<GetQueryError<typeof pg, typeof _nested>>(
	toBe<DbtyperError<3420, "Aggregate functions are not allowed in WHERE">>(),
)
const _inOn = `select t.id from t join u on u.t_id = t.id and max(u.id) > 1` as const
expectType<GetQueryError<typeof pg, typeof _inOn>>(
	toBe<DbtyperError<3420, "Aggregate functions are not allowed in JOIN ON">>(),
)
const _inUpdate = `update t set n = 1 where count(*) > 0` as const
expectType<GetQueryError<typeof lite, typeof _inUpdate>>(
	toBe<DbtyperError<3420, "Aggregate functions are not allowed in WHERE">>(),
)
const _inDelete = `delete from t where max(n) > 0` as const
expectType<GetQueryError<typeof pg, typeof _inDelete>>(
	toBe<DbtyperError<3420, "Aggregate functions are not allowed in WHERE">>(),
)

// still valid: HAVING, a subquery in WHERE, SQLite's two-argument max (a scalar there)
const _having = await pg.query(`select name from t group by name having count(*) > 1`)
expectType<typeof _having>(toBe<{ name: string }[]>())
const _sub = await pg.query(`select id from t where n > (select max(n) from t)`)
expectType<typeof _sub>(toBe<{ id: number }[]>())
const _scalarMax = await lite.query(`select id from t where max(n, 1) > 1`)
expectType<typeof _scalarMax>(toBe<{ id: number }[]>())

// substr(): 2 or 3 arguments
const _noArgs = `select substr() as s from t` as const
expectType<GetQueryError<typeof pg, typeof _noArgs>>(toBe<DbtyperError<3647, "substr takes 2 or 3 arguments">>())
expectType<GetQueryError<typeof lite, typeof _noArgs>>(toBe<DbtyperError<3647, "substr takes 2 or 3 arguments">>())
const _oneArg = `select substr(name) as s from t` as const
expectType<GetQueryError<typeof lite, typeof _oneArg>>(toBe<DbtyperError<3647, "substr takes 2 or 3 arguments">>())
const _fourArgs = `select substr(name, 1, 2, 3) as s from t` as const
expectType<GetQueryError<typeof pg, typeof _fourArgs>>(toBe<DbtyperError<3647, "substr takes 2 or 3 arguments">>())
const _substr = await pg.query(`select substr(name, 2) as a, substr(name, 1, 2) as b from t`)
expectType<typeof _substr>(toBe<{ a: string; b: string }[]>())
const _substrLite = await lite.query(`select substr(name, 2) as a, substr(name, 1, 2) as b from t`)
expectType<typeof _substrLite>(toBe<{ a: string; b: string }[]>())
