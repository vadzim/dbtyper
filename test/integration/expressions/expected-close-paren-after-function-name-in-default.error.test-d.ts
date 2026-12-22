// Integration Test: Expected close paren after function name in DEFAULT (5001)
import { sqlMigrations, type GetQueryError } from "../../../src/core/sql-database.ts"
import { mockDriver } from "../../test-utils/test-databases.ts"
import { expectType, toBe } from "../../test-utils/type-test-utils.ts"
import type { DbtyperError } from "../../../src/dbtyper-error.ts"

const db = sqlMigrations({ driver: mockDriver }).database()

// ❌ ERROR: Expected close paren after function name in DEFAULT
const query = `create table items (id text not null, created timestamp default now( invalid));` as const // ERR-17: a bracket never closed is 1008 (#393)

// @ts-expect-error
await db.query(query)

type ReturnedError = GetQueryError<typeof db, typeof query>

expectType<ReturnedError>(toBe<DbtyperError<5001, "Expected `)` after function name in DEFAULT">>())
