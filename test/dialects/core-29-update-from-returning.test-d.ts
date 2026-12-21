// Check CORE-29 (spec 89e5e7c), the UPDATE … FROM … RETURNING clause: PostgreSQL types the FROM item's column,
// SQLite gives dbtyper:2307 as in DML-22 (its RETURNING sees only the target table).
import type { GetQueryError } from "../../src/core/sql-database.ts"
import type { DbtyperError } from "../../src/dbtyper-error.ts"
import { liteDb, type PgRows } from "../test-utils/narrowing-rows.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

type Code<E> = E extends DbtyperError<infer C, string> ? C : E
type Q = `update users set name = 'x' from posts where posts.title = users.email returning posts.title`

expectType<PgRows<Q>>(toBe<{ title: string }[]>()) // Check CORE-29, PostgreSQL
expectType<Code<GetQueryError<typeof liteDb, Q>>>(toBe<2307>()) // Check CORE-29, SQLite (DML-22)
