// #282, TYPE-3: the short spellings `timestamptz` / `timetz` are typed like the long ones in a cast too
// (`x::timestamptz`, `CAST(x AS timestamptz)`, `:p::timestamptz[]`), not only in column declarations.
import { sqlMigrations } from "../../src/core/sql-database.ts"
import { postgresSqlDriver } from "../../src/postgres/index.ts"
import type { QueryParamTypes } from "../test-utils/query-param-types.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

const db = sqlMigrations({ driver: postgresSqlDriver({ sql: undefined as never }) })
	.apply(`create table t (id integer primary key, d timestamptz, tt timetz);`)
	.database()

const _r1 = await db.query(
	`select now()::timestamptz as a, d::timestamptz as b, cast(d as timestamptz) as c, d::timestamp with time zone as e, tt::timetz as f from t`,
)
expectType<typeof _r1>(toBe<{ a: Date; b: Date | null; c: Date | null; e: Date | null; f: string | null }[]>())
// TYPE-3: arithmetic and comparison on the cast value, and an array of it
const _r2 = await db.query(`select (:now::timestamptz) - interval '1 day' as x`, { now: new Date() })
expectType<typeof _r2>(toBe<{ x: Date }[]>())
const _r3 = await db.query(`select :ts::timestamptz[] as x`, { ts: [new Date()] })
expectType<typeof _r3>(toBe<{ x: readonly Date[] }[]>())
const _p4 = `select id from t where d > :now::timestamptz` as const
expectType<QueryParamTypes<typeof db, typeof _p4, { now: Date }>>(toBe<{ now: Date | string }>())
const _r5 = await db.query(`insert into t (id, d) values (1, :at::timestamptz)`, { at: new Date() })
expectType<typeof _r5>(toBe<[]>())
