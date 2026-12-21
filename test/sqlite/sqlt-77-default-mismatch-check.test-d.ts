// Check SQLT-77, last clause (spec 89e5e7c): `create table n (c integer default 'x')` → dbtyper:2510 (CORE-16).
import { sqlMigrations, type GetApplyError } from "../../src/core/sql-database.ts"
import type { DbtyperError } from "../../src/dbtyper-error.ts"
import { sqliteMockDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

type Code<E> = E extends DbtyperError<infer C, string> ? C : E
const _m = sqlMigrations({ driver: sqliteMockDriver })
expectType<Code<GetApplyError<typeof _m, `create table n (c integer default 'x')`>>>(toBe<2510>())
