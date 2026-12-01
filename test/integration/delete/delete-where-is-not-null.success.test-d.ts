// Integration Test: DELETE
import { sqlMigrations } from "../../../src/core/sql-database.ts"
import { expectType, toBe } from "../../test-utils/type-test-utils.ts"
import { mockDriver } from "../../test-utils/test-databases.ts"

const _db = sqlMigrations({ driver: mockDriver }).apply(`create table users (id text, name text);`).database()
// ✅ SUCCESS: WHERE column IS NOT NULL narrows it in RETURNING (CORE-29)

const _result = await _db.query(`delete from users where name is not null returning *;`)

expectType<typeof _result>(
	toBe<
		Array<{
			id: string | null
			name: string
		}>
	>(),
)
