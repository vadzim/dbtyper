// Integration Test: CAST Expression Syntax
import { sqlMigrations, type GetQueryError } from "../../../src/core/sql-database.ts"
import { mockDriver } from "../../test-utils/test-databases.ts"
import { expectType, toBe } from "../../test-utils/type-test-utils.ts"
import type { DbtyperError } from "../../../src/dbtyper-error.ts"

const db = sqlMigrations({ driver: mockDriver }).apply(`create table users (id integer not null);`).database()

// ❌ ERROR: Expected `)` after CAST type
const query = `select cast('text' as integer as x) from users;` as const // ERR-17: a bracket never closed is 1008 (#393)

// @ts-expect-error
await db.query(query)

type ReturnedError = GetQueryError<typeof db, typeof query>

expectType<ReturnedError>(toBe<DbtyperError<4501, "Expected `)` after CAST type">>())
