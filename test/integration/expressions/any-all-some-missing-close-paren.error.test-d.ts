// Integration Test: ANY/ALL/SOME Syntax
import { sqlMigrations, type GetQueryError } from "../../../src/core/sql-database.ts"
import { mockDriver } from "../../test-utils/test-databases.ts"
import { expectType, toBe } from "../../test-utils/type-test-utils.ts"
import type { DbtyperError } from "../../../src/dbtyper-error.ts"

const db = sqlMigrations({ driver: mockDriver }).apply(`create table users (id integer not null);`).database()

// ❌ ERROR: Expected ) after ANY/ALL/SOME expression
const query = `select 5 = any(array[1,2,3] as x) from users;` as const // ERR-17: a bracket never closed is 1008 (#393)

// @ts-expect-error
await db.query(query)

type ReturnedError = GetQueryError<typeof db, typeof query>

expectType<ReturnedError>(toBe<DbtyperError<4804, "Expected ) after ANY/ALL/SOME expression">>())
