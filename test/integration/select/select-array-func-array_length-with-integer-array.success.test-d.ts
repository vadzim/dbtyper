// Integration Test: SELECT with array functions - array_length with integer array
// Integration Test: Array functions
import { sqlMigrations } from "../../../src/core/sql-database.ts"
import { expectType, toBe } from "../../test-utils/type-test-utils.ts"
import { mockDriver } from "../../test-utils/test-databases.ts"

const _db = sqlMigrations({ driver: mockDriver })
	.apply(`create table items (id integer not null, tags text[] not null, nums integer[] not null);`)
	.database()
// ✅ SUCCESS: array_length with integer array

const _result = await _db.query(`select array_length(nums, 1) as num_len from items;`)

expectType<typeof _result>(
	toBe<
		Array<{
			num_len: number | null // FN-Q2, #308: NULL for an empty array
		}>
	>(),
)
