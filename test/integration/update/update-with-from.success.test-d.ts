// Integration Test: UPDATE
import { sqlMigrations } from "../../../src/core/sql-database.ts"
import { expectType, toBe } from "../../test-utils/type-test-utils.ts"
import { mockDriver } from "../../test-utils/test-databases.ts"

const _db = sqlMigrations({ driver: mockDriver })
	.apply(`create table users (id text, name text);`)
	.apply(`create table posts (id text, user_id text, title text);`)
	.database()
// UPDATE...FROM clause (PostgreSQL extension); the WHERE equality narrows users.id, not the SET column (CORE-29)

const _result = await _db.query(
	`update users set name = 'Author' from posts where users.id = posts.user_id returning users.*;`,
)

expectType<typeof _result>(
	toBe<
		{
			name: string | null
			id: string
		}[]
	>(),
)
