// Regression #368 (CORE-30, SEL-27): an aggregate inside the arguments of a non-aggregate call makes the query an
// aggregate query, so a bare column beside `coalesce(max(id), 0)` is an error, not a plain row.
import { expectType, toBe } from "../test-utils/type-test-utils.ts"
import type { GetQueryError } from "../../src/core/sql-database.ts"
import { type PgRows, pgDb } from "../test-utils/narrowing-rows.ts"

expectType<PgRows<`select coalesce(max(id), 0) as m from users`>>(toBe<{ m: number }[]>())
expectType<PgRows<`select abs(coalesce(max(id), 0)) as m from users`>>(toBe<{ m: number }[]>())
// no error type is named here: any error (not never) proves the aggregate was seen
expectType<
	[GetQueryError<typeof pgDb, `select name, coalesce(max(id), 0) as m from users`>] extends [never] ? false : true
>(toBe<true>())
