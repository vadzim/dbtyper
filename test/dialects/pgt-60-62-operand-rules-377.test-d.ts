// PGT-60, PGT-61 (#377): operators typed by their operands leave the other uses of the same symbols alone.
import { sqlMigrations } from "../../src/core/sql-database.ts"
import { mockDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"
import type { QueryParamTypes } from "../test-utils/query-param-types.ts"

const db = sqlMigrations({ driver: mockDriver })
	.apply(`create table t (id int primary key, body text not null, tags text[] not null, j jsonb not null)`)
	.database()

// a string literal fits no text-search type: `||` stays text concatenation, `&&` the array overlap
const _a = await db.query(`select 'a' || 'b' as a, body || 'x' as b, tags && tags as c from t`)
expectType<typeof _a>(toBe<{ a: string; b: string; c: boolean }[]>())

// a parameter next to a tsquery is a string; `@@` on a NULL literal is NULL
expectType<QueryParamTypes<typeof db, `select to_tsquery('a') && $1 as q from t`, [string]>>(toBe<[string]>())
const _b = await db.query(`select body @@ null as n, !! to_tsquery('a') && to_tsquery('b') as q from t`)
expectType<typeof _b>(toBe<{ n: boolean | null; q: string }[]>())
