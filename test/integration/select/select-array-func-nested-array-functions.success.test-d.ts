// Integration Test: SELECT with array functions - nested array functions
// Integration Test: Array functions
import { sqlMigrations } from "../../../src/core/sql-database.ts"
import { expectType, toBe } from "../../test-utils/type-test-utils.ts"
import { mockDriver } from "../../test-utils/test-databases.ts"

const _db = sqlMigrations({ driver: mockDriver })
	.apply(`create table items (id integer not null, tags text[] not null, nums integer[] not null);`)
	.database()
// ✅ SUCCESS: nested array functions

const _result = await _db.query(`select array_length(array_append(tags, 'extra'), 1) as nested_len from items;`)

expectType<typeof _result>(
	toBe<
		{
			nested_len: number | null // FN-Q2, #308: NULL for an empty array
		}[]
	>(),
)
