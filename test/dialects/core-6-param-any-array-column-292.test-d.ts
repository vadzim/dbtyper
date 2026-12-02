// #292, CORE-6: a parameter compared with ANY / ALL of an array column takes the array's element type
// (`WHERE :category = ANY(categories)`), as `id = ANY(:ids)` makes `:ids` an array of the left type (FN-22).
import { sqlMigrations } from "../../src/core/sql-database.ts"
import { postgresSqlDriver } from "../../src/postgres/index.ts"
import type { QueryParamTypes } from "../test-utils/query-param-types.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

const db = sqlMigrations({ driver: postgresSqlDriver({ sql: undefined as never }) })
	.apply(`create type mood as enum ('a', 'b');`)
	.apply(`create table t (id integer primary key, roles text[] not null, ms mood[], ns int[]);`)
	.database()

expectType<QueryParamTypes<typeof db, `select id from t where :r = any(roles)`, { r: string }>>(toBe<{ r: string }>())
expectType<QueryParamTypes<typeof db, `select id from t where :m = any(ms) and :n <> all(ns)`, { m: "a"; n: number }>>(
	toBe<{ m: "a" | "b"; n: number }>(),
)
const _r1 = await db.query(`select id from t where :r = any(roles)`, { r: "x" })
expectType<typeof _r1>(toBe<{ id: number }[]>())
const _r2 = await db.query(`select id from t where $1 = some(roles)`, ["x"])
expectType<typeof _r2>(toBe<{ id: number }[]>())
