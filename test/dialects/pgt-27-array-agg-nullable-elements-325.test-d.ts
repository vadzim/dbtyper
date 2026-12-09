// #325 (PGT-27, PGT-Q14 for now B): array_agg elements follow the argument's nullability, also through an outer join:
// `array_agg(b.x)` over a LEFT JOIN returns `[null]` for a row of `a` without a match.
import { sqlMigrations } from "../../src/core/sql-database.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"
import { mockDriver } from "../test-utils/test-databases.ts"

const db = sqlMigrations({ driver: mockDriver })
	.apply(`create table a (id int primary key); create table b (a_id int, x text not null);`)
	.database()

// Check PGT-27: `select array_agg(b.x) as xs from a left join b on b.a_id = a.id group by a.id`
const _left = await db.query(`select array_agg(b.x) as xs from a left join b on b.a_id = a.id group by a.id`)
expectType<typeof _left>(toBe<{ xs: readonly (string | null)[] }[]>())

// Check PGT-27: same tables; `select array_agg(b.x) as xs from b group by b.a_id`
const _inner = await db.query(`select array_agg(b.x) as xs from b group by b.a_id`)
expectType<typeof _inner>(toBe<{ xs: readonly string[] }[]>())

// PGT-27: a nullable column gives nullable elements; without GROUP BY the array itself is nullable (no rows)
const _nullable = await db.query(`select array_agg(a_id) as ids from b`)
expectType<typeof _nullable>(toBe<{ ids: readonly (number | null)[] | null }[]>())
