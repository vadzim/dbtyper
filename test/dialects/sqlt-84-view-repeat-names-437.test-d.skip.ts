// SQLT-84 (#437): a SQLite view may repeat an output name; the columns are `a || 1` and `a || 1:1`. A plain SELECT and
// a PostgreSQL view keep CORE-11's 3410. Skipped until the implementer turns it on (rename the file to `.test-d.ts`).
import { sqlMigrations, type CheckedSql } from "../../src/index.ts"
import { mockDriver, sqliteDriver, sqliteMockDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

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
// @ts-expect-error 3410: the PostgreSQL view is refused (a repeated name)
pg.apply(`create view v as select a || '1', a || '1' from t;`)
