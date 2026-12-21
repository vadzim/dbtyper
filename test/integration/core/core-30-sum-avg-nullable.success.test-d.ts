// Integration Test: CORE-30: without GROUP BY sum and avg are nullable
import { sqlMigrations } from "../../../src/core/sql-database.ts"
import { expectType, toBe } from "../../test-utils/type-test-utils.ts"
import { mockDriver } from "../../test-utils/test-databases.ts"

const _db = sqlMigrations({ driver: mockDriver })
	.apply(`create table users (id integer not null, name text not null, email text);`)
	.database()

// ✅ SUCCESS: CORE-30: without GROUP BY sum and avg are nullable
const _result = await _db.query(`select sum(id) as s, avg(id) as v from users;`)

expectType<typeof _result>(toBe<{ s: string | null; v: string | null }[]>())
