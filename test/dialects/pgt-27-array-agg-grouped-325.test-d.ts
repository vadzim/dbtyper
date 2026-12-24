// #325 (PGT-27 with CORE-30): now that CORE-30 has landed, the whole column type of both PGT-27 array_agg Checks: the
// array is non-null under GROUP BY, its elements follow the argument's nullability (PGT-Q14 B).
import { sqlMigrations } from "../../src/core/sql-database.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"
import { mockDriver } from "../test-utils/test-databases.ts"

const db = sqlMigrations({ driver: mockDriver })
	.apply(`create table a (id int primary key); create table b (a_id int, x text not null);`)
	.database()

// Check PGT-27: `select array_agg(b.x) as xs from a left join b on b.a_id = a.id group by a.id` → `{ xs: readonly (string | null)[] }`
const _left = await db.query(`select array_agg(b.x) as xs from a left join b on b.a_id = a.id group by a.id`)
expectType<typeof _left>(toBe<{ xs: readonly (string | null)[] }[]>())

// Check PGT-27: same tables; `select array_agg(b.x) as xs from b group by b.a_id` → `{ xs: readonly string[] }`
const _inner = await db.query(`select array_agg(b.x) as xs from b group by b.a_id`)
expectType<typeof _inner>(toBe<{ xs: readonly string[] }[]>())
