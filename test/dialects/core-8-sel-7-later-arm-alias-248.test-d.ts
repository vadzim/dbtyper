// #248: output names come from the first arm of a set operation (CORE-8), so SEL-7's alias rule
// (error 3402) applies to the first arm only; a later arm's unaliased expression is fine.
import { sqlMigrations, type GetQueryError } from "../../src/core/sql-database.ts"
import type { DbtyperError } from "../../src/dbtyper-error.ts"
import { mockDriver, sqliteMockDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

type Code<E> = E extends DbtyperError<infer C, string> ? C : E

const _pg = sqlMigrations({ driver: mockDriver }).apply(`create table t (id int primary key, a int);`).database()
const _lite = sqlMigrations({ driver: sqliteMockDriver })
	.apply(`create table t (id integer primary key not null, a integer);`)
	.database()

// CORE-8: the second arm needs no alias
const _r1 = await _pg.query(`select id, a as x from t union all select id, null::int from t`)
expectType<typeof _r1>(toBe<{ id: number; x: number | null }[]>())
const _r2 = await _pg.query(`select id, a as x from t union select id, a + 1 from t`)
expectType<typeof _r2>(toBe<{ id: number; x: number | null }[]>())
const _r3 = await _pg.query(`select id, a as x from t union all (select id, a * 2 from t)`)
expectType<typeof _r3>(toBe<{ id: number; x: number | null }[]>())
const _r4 = await _pg.query(`select id, a as x from t union all select id, 1 from t union all select id, 2 from t`)
expectType<typeof _r4>(toBe<{ id: number; x: number | null }[]>())
const _r5 = await _lite.query(`select id, a as x from t union all select id, a + 1 from t`)
expectType<typeof _r5>(toBe<{ id: number; x: number | null }[]>())
// CREATE TABLE … AS SELECT … UNION ALL SELECT … (the lemmy shape)
const _ctas = sqlMigrations({ driver: mockDriver })
	.apply(`create table t (id int primary key, a int);`)
	.apply(`create table c as select id, a as x from t union all select id, null::int from t;`)
	.database()
const _r6 = await _ctas.query(`select id, x from c`)
expectType<typeof _r6>(toBe<{ id: number | null; x: number | null }[]>())

// SEL-7: the first arm still needs its aliases (3402)
type _E1 = Code<GetQueryError<typeof _pg, `select id, a + 1 from t union all select id, a as x from t`>>
expectType<_E1>(toBe<3402>())

// Check SEL-7 (spec PR #37): no 3402 for an unaliased expression in a later branch, both dialects
const _u = sqlMigrations({ driver: mockDriver }).apply(`create table users (id integer not null, name text not null)`)
const _uLite = sqlMigrations({ driver: sqliteMockDriver }).apply(
	`create table users (id integer not null, name text not null)`,
)
const _sel7 = await _u.database().query(`select id, name from users union all select 1, 'x' || name from users;`)
expectType<typeof _sel7>(toBe<{ id: number; name: string }[]>())
const _sel7Lite = await _uLite
	.database()
	.query(`select id, name from users union all select 1, 'x' || name from users;`)
expectType<typeof _sel7Lite>(toBe<{ id: number; name: string }[]>())
