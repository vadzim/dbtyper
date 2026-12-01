// Integration Test: SELECT
import { sqlMigrations } from "../../../src/core/sql-database.ts"
import { expectType, toBe } from "../../test-utils/type-test-utils.ts"
import { mockDriver } from "../../test-utils/test-databases.ts"

const _db = sqlMigrations({ driver: mockDriver }).apply(`create table users (id text, name text);`).database()

// ✅ SUCCESS: simple CTE (CORE-28: the CTE narrows id)

const _result = await _db.query(
	`with active_users as (select * from users where id is not null) 
     select * from active_users;`,
)

expectType<typeof _result>(
	toBe<
		{
			name: string | null
			id: string
		}[]
	>(),
)
