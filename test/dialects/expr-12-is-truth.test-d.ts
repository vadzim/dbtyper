// Check EXPR-12 (dbtyper-spec design/not-null-narrowing 2af1283, EXPR-Q11 A; the lead's request): on PostgreSQL a boolean
// operand takes IS [NOT] TRUE / FALSE / UNKNOWN and yields a non-null boolean; another operand stays 5002 / 5003.
// SQLite keeps SQLT-33: `IS NOT <value>` is null-safe there, and `unknown` is a column name.
import { expectType, toBe } from "../test-utils/type-test-utils.ts"
import type { GetQueryError } from "../../src/core/sql-database.ts"
import type { DbtyperError } from "../../src/dbtyper-error.ts"
import { type PgRows, type LiteRows, pgDb, liteDb } from "../test-utils/narrowing-rows.ts"

expectType<PgRows<`select (email = 'a') is not true as t, (email = 'a') is unknown as u from users`>>(
	toBe<{ t: boolean; u: boolean }[]>(),
)
expectType<PgRows<`select (id > 1) is false as f, (id > 1) is not unknown as n, (id > 1) is true as t from users`>>(
	toBe<{ f: boolean; n: boolean; t: boolean }[]>(),
)
expectType<GetQueryError<typeof pgDb, `select email from users where email is true`>>(
	toBe<DbtyperError<5002, "Expected NULL after IS">>(),
)
expectType<GetQueryError<typeof pgDb, `select email from users where email is not false`>>(
	toBe<DbtyperError<5003, "Expected NULL after IS NOT">>(),
)
expectType<LiteRows<`select (email = 'a') is not true as t from users`>>(toBe<{ t: number }[]>())
expectType<GetQueryError<typeof liteDb, `select (email = 'a') is unknown as u from users`>>(
	toBe<DbtyperError<2300, "Unknown column unknown in SELECT list">>(),
)

// Check EXPR-12 (spec d390443): `id > 1 is true` reads as `(id > 1) is true`
expectType<PgRows<`select id > 1 is true as t from users`>>(toBe<{ t: boolean }[]>())
