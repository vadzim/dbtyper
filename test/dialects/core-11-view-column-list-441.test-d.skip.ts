// CORE-11, SQLT-84 (#441, spec 44be23f): a view's column list names the columns, so it replaces repeated select-list
// names. `create view x (p, q) as select a, a from t` is applied in both dialects; a repeat in the list itself,
// `y (p, p)`, is `p`, `p:1` on SQLite and CORE-11's 3410 on PostgreSQL. Skipped until the implementer turns it on
// (rename the file to `.test-d.ts`).
import { sqlMigrations, type GetApplyError } from "../../src/core/sql-database.ts"
import { mockDriver, sqliteMockDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"
import type { ErrorCode } from "../test-utils/error-test-utils.ts"

const lite = sqlMigrations({ driver: sqliteMockDriver }).apply(`create table t (a text);`)
const pg = sqlMigrations({ driver: mockDriver }).apply(`create table t (a text);`)

// Check SQLT-84: `create view x (p, q) as select a, a from t` is applied on SQLite, `select * from x` has p and q
const _liteX = await lite.apply(`create view x (p, q) as select a, a from t;`).database().query(`select * from x`)
expectType<typeof _liteX>(toBe<{ p: string | null; q: string | null }[]>())

// Check SQLT-84 (CORE-11): the same view is applied on PostgreSQL
const _pgX = await pg.apply(`create view x (p, q) as select a, a from t;`).database().query(`select * from x`)
expectType<typeof _pgX>(toBe<{ p: string | null; q: string | null }[]>())
expectType<ErrorCode<GetApplyError<typeof pg, `create view x (p, q) as select a, a from t;`>>>(toBe<null>())

// Check SQLT-84: `create view y (p, p) as select a, a from t` is applied on SQLite, as `p` and `p:1`
const _liteY = await lite.apply(`create view y (p, p) as select a, a from t;`).database().query(`select * from y`)
expectType<typeof _liteY>(toBe<{ p: string | null; "p:1": string | null }[]>())

// Check CORE-11: the same repeat in the column list is 3410 on PostgreSQL
expectType<ErrorCode<GetApplyError<typeof pg, `create view y (p, p) as select a, a from t;`>>>(toBe<3410>())
