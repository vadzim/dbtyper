// SQLT-84 (#437, #441): a SQLite view may repeat an output name; the columns are `a || 1` and `a || 1:1`. A plain SELECT and
// a PostgreSQL view keep CORE-11's 3410. Skipped until the implementer turns it on (rename the file to `.test-d.ts`).
import { sqlMigrations, type CheckedSql, type GetApplyError } from "../../src/index.ts"
import { mockDriver, sqliteDriver, sqliteMockDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"
import type { ErrorCode } from "../test-utils/error-test-utils.ts"

const lite = sqlMigrations({ driver: sqliteMockDriver }).apply(`create table t (a text);`)

// Check SQLT-84: `create view v as select a || 1, a || 1 from t;` is applied, and `select * from v` has both names
const _v = await lite.apply(`create view v as select a || 1, a || 1 from t;`).database().query(`select * from v`)
expectType<typeof _v>(toBe<{ "a || 1": string | null; "a || 1:1": string | null }[]>())

// Check SQLT-84: a plain SELECT stays CORE-11's error
const _liteDb = sqlMigrations({ driver: sqliteDriver }).apply(`create table t (a text);`).database()
expectType<
	CheckedSql<typeof _liteDb, `select a || 1, a || 1 from t`> extends `error [dbtyper:3410]: ${string}` ? true : false
>(toBe<true>())

// Check SQLT-84: so does a PostgreSQL view
const pg = sqlMigrations({ driver: mockDriver }).apply(`create table t (a text);`)
expectType<ErrorCode<GetApplyError<typeof pg, `create view v as select a, a from t;`>>>(toBe<3410>())

// #441: with a column list each column keeps its own type, by position, also when the names repeat
const _z = await lite.apply(`create view z (p, p) as select a, 1 from t;`).database().query(`select * from z`)
expectType<typeof _z>(toBe<{ p: string | null; "p:1": number }[]>())
const _pz = await pg.apply(`create view z (p, q) as select a, 1 as a from t;`).database().query(`select * from z`)
expectType<typeof _pz>(toBe<{ p: string | null; q: number }[]>())
const _u = await pg
	.apply(`create view u (p, q) as select a, 1 as a from t union all select a, 2 from t;`)
	.database()
	.query(`select * from u`)
expectType<typeof _u>(toBe<{ p: string | null; q: number }[]>())
// a repeat that differs in case only (SQLite 3.54.1: `p`, `P:1`)
const _w = await lite.apply(`create view w (p, P) as select a, a from t;`).database().query(`select * from w`)
expectType<typeof _w>(toBe<{ p: string | null; "P:1": string | null }[]>())
// review #441: a later arm's nullability reaches the column; #442: a shorter list is 3910 on SQLite only
const _un = await pg
	.apply(`create view un (p, q) as select a, 1 as a from t union all select a, null from t;`)
	.database()
	.query(`select * from un`)
expectType<typeof _un>(toBe<{ p: string | null; q: number | null }[]>())
const _m = await pg.apply(`create view m (p) as select a, a from t;`).database().query(`select * from m`)
expectType<typeof _m>(toBe<{ p: string | null; a: string | null }[]>())
expectType<ErrorCode<GetApplyError<typeof lite, `create view m (p) as select a, a from t;`>>>(toBe<3910>())
// #442: a shorter list whose kept name repeats a listed one is SCHEMA-17's 3911 on PostgreSQL
const _pgTwo = sqlMigrations({ driver: mockDriver }).apply(`create table u (b text, a text);`)
expectType<ErrorCode<GetApplyError<typeof _pgTwo, `create view k (a) as select b, a from u;`>>>(toBe<3911>())
