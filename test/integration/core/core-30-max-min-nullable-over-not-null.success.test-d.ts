// Integration Test: CORE-30: without GROUP BY max and min are nullable also over NOT NULL columns
import { sqlMigrations } from "../../../src/core/sql-database.ts"
import { expectType, toBe } from "../../test-utils/type-test-utils.ts"
import { mockDriver } from "../../test-utils/test-databases.ts"

const _db = sqlMigrations({ driver: mockDriver })
	.apply(`create table users (id integer not null, name text not null, email text);`)
	.database()

// ✅ SUCCESS: CORE-30: without GROUP BY max and min are nullable also over NOT NULL columns
const _result = await _db.query(`select max(id) as m, min(name) as n from users;`)

expectType<typeof _result>(toBe<{ m: number | null; n: string | null }[]>())
