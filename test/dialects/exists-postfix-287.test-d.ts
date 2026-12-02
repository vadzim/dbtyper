// EXPR-16, #287: `EXISTS (…)` is an operand like any other (PostgreSQL's `c_expr`), so a cast, a comparison or an operator may
// follow it: `SELECT EXISTS (…)::boolean` (a common sqlc idiom) parses with or without FROM.
import { sqlMigrations } from "../../src/core/sql-database.ts"
import { mockDriver, sqliteMockDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

const db = sqlMigrations({ driver: mockDriver }).apply(`create table t (id integer primary key, n integer);`).database()

const _plain = await db.query(`select exists (select 1 from t) as e`)
expectType<typeof _plain>(toBe<{ e: boolean }[]>())
const _cast = await db.query(`select exists (select 1 from t where id = 1)::boolean as e`)
expectType<typeof _cast>(toBe<{ e: boolean }[]>())
const _cmp = await db.query(`select exists (select 1 from t) = false as e, not exists (select 1 from t) as ne`)
expectType<typeof _cmp>(toBe<{ e: boolean; ne: boolean }[]>())
const _where = await db.query(
	`select id from t where exists (select 1 from t as u where u.id = t.n)::boolean and not exists (select 1 from t as w where w.n = t.id)`,
)
expectType<typeof _where>(toBe<{ id: number }[]>())
const _cte = await db.query(`with x as (select exists (select 1 from t)::boolean as e) select e from x`)
expectType<typeof _cte>(toBe<{ e: boolean }[]>())

const lite = sqlMigrations({ driver: sqliteMockDriver }).apply(`create table t (id integer primary key);`).database()
const _lite = await lite.query(`select exists (select 1 from t) = 0 as e`)
expectType<typeof _lite>(toBe<{ e: number }[]>())
