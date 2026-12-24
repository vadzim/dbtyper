// #395 regression (PGT-60): operands with no type of their own take `text @@ text`, as PostgreSQL 17 does (an unknown
// operand prefers the string category: `pg_typeof('a' @@ 'b')` is boolean, `prepare p as select $1 @@ $2` takes
// `{text,text}`). Before, `'a' @@ 'b'` was dbtyper:3661 "Operator @@ does not take text and text".
import { sqlMigrations, type GetQueryError } from "../../src/core/sql-database.ts"
import type { DbtyperError } from "../../src/dbtyper-error.ts"
import type { QueryParamTypes } from "../test-utils/query-param-types.ts"
import { mockDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

type Err<E> = E extends DbtyperError<infer C, infer M> ? [C, M] : E

const db = sqlMigrations({ driver: mockDriver })
	.apply(`create table items (id int primary key, body text not null, n int not null)`)
	.database()

// PGT-60: two string literals, a literal and NULL
const _a = await db.query(`select 'a' @@ 'b' as a, null @@ 'b' as b, 'a' @@ null as c from items`)
expectType<typeof _a>(toBe<{ a: boolean; b: boolean | null; c: boolean | null }[]>())

// PGT-60: a bare parameter opposite a literal or another parameter is `text`
expectType<QueryParamTypes<typeof db, `select $1 @@ 'b' as a from items`, [string]>>(toBe<[string]>())
expectType<QueryParamTypes<typeof db, `select 'a' @@ $1 as a from items`, [string]>>(toBe<[string]>())
expectType<QueryParamTypes<typeof db, `select $1 @@ $2 as a from items`, [string, string]>>(toBe<[string, string]>())
const _b = await db.query(`select $1 @@ $2 as a from items`, ["a", "b"])
expectType<typeof _b>(toBe<{ a: boolean }[]>())

// PGT-60: a typed operand still decides (PostgreSQL: "operator does not exist: integer @@ unknown")
expectType<Err<GetQueryError<typeof db, `select n @@ 'b' as a from items`>>>(
	toBe<[3661, "Operator @@ does not take integer and text"]>(),
)
expectType<Err<GetQueryError<typeof db, `select n @@ to_tsquery('b') as a from items`>>>(
	toBe<[3661, "Operator @@ does not take integer and tsquery"]>(),
)
// an operator with no text pair row: PostgreSQL says "operator is not unique: unknown <-> unknown"
expectType<Err<GetQueryError<typeof db, `select 'a' <-> 'b' as a from items`>>>(
	toBe<[3661, "Operator <-> does not take text and text"]>(),
)
