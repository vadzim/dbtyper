// Integration Test: Lexer - unmatched closing bracket
import { sqlMigrations, type GetQueryError } from "../../../src/core/sql-database.ts"
import { mockDriver } from "../../test-utils/test-databases.ts"
import { expectType, toBe } from "../../test-utils/type-test-utils.ts"
import type { DbtyperError } from "../../../src/dbtyper-error.ts"

const db = sqlMigrations({ driver: mockDriver }).database()

// ❌ ERROR: unmatched closing bracket (parser error, not lexer)
const query = `SELECT 1]` as const

// @ts-expect-error
await db.query(query)

type ReturnedError = GetQueryError<typeof db, typeof query>

expectType<ReturnedError>(
	toBe<
		DbtyperError<
			1106,
			"Expected FROM after SELECT list, or the list holds a form dbtyper does not support (for example substring(x from 'a'), an array slice a[1:2])"
		>
	>(),
)
