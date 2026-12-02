// #285, SEL-27: a parameter is one value for the whole query, like a literal, so an aggregate compared with it
// (`count(*) < :n::int`, `max(a) = :x`, `array_agg(age) = :ages`) is valid in a grouped SELECT; a column still is not.
import { sqlMigrations, type GetQueryError } from "../../src/core/sql-database.ts"
import type { DbtyperError } from "../../src/dbtyper-error.ts"
import { postgresSqlDriver } from "../../src/postgres/index.ts"
import { sqliteDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

type Code<E> = E extends DbtyperError<infer C, string> ? C : E

const schema = `create table t (id integer primary key, a integer);`
const db = sqlMigrations({ driver: postgresSqlDriver({ sql: undefined as never }) })
	.apply(schema)
	.database()

const _r1 = await db.query(`select count(*) = :x as eq, max(a) = :x as m from t`, { x: 1 })
expectType<typeof _r1>(toBe<{ eq: boolean; m: boolean | null }[]>())
const _r2 = await db.query(`select count(*) < :n::int as ok from t`, { n: 1 })
expectType<typeof _r2>(toBe<{ ok: boolean }[]>())
const _r3 = await db.query(`select count(*) = $1 as eq from t`, [1])
expectType<typeof _r3>(toBe<{ eq: boolean }[]>())
const _r4 = await db.query(`select a, count(*) = :x as eq from t group by a`, { x: 1 })
expectType<typeof _r4>(toBe<{ a: number | null; eq: boolean }[]>())
const _r5 = await db.query(`select array_agg(a) = :xs as eq from t`, { xs: [1] })
expectType<typeof _r5>(toBe<{ eq: boolean | null }[]>())
// SEL-27: a column outside an aggregate is still 3403
expectType<Code<GetQueryError<typeof db, `select a = 1 as eq, count(*) as c from t`>>>(toBe<3403>())

const lt = sqlMigrations({ driver: sqliteDriver }).apply(schema).database()
const _s1 = await lt.query(`select count(*) < :n as ok from t`, { n: 1 })
expectType<typeof _s1>(toBe<{ ok: number }[]>())
