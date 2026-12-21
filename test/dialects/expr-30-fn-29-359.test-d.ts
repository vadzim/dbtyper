// #359 Checks EXPR-30 and FN-29 (verification/expressions.md, functions.md), in both dialects.
import { sqlMigrations, type GetQueryError } from "../../src/core/sql-database.ts"
import type { DbtyperError } from "../../src/dbtyper-error.ts"
import { mockDriver, sqliteMockDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

const ddl = `create table t (id integer not null, name text not null);
create table users (id integer not null, name text not null);`
const pg = sqlMigrations({ driver: mockDriver }).apply(ddl).database()
const lite = sqlMigrations({ driver: sqliteMockDriver }).apply(ddl).database()

// Check EXPR-30: COLLATE after an expression and after an ORDER BY term leaves the type unchanged
const _pgCollate = await pg.query(`select name collate "C" as n from t order by name collate "C"`)
expectType<typeof _pgCollate>(toBe<{ n: string }[]>())
const _liteCollate = await lite.query(`select name collate nocase as n from t order by name collate nocase`)
expectType<typeof _liteCollate>(toBe<{ n: string }[]>())
// Check EXPR-30: no name after COLLATE
expectType<GetQueryError<typeof pg, "select name collate from t">>(
	toBe<DbtyperError<5022, "Expected a collation name after COLLATE">>(),
)
expectType<GetQueryError<typeof lite, "select name collate from t">>(
	toBe<DbtyperError<5022, "Expected a collation name after COLLATE">>(),
)

// Check FN-29: DISTINCT keeps the type and nullability of the same aggregate
const _pgDistinct = await pg.query(`select count(distinct name) as a, sum(distinct id) as b from users`)
expectType<typeof _pgDistinct>(toBe<{ a: string; b: string | null }[]>())
const _liteDistinct = await lite.query(`select count(distinct name) as a, sum(distinct id) as b from users`)
expectType<typeof _liteDistinct>(toBe<{ a: number; b: number | null }[]>())
// Check FN-29: count(DISTINCT *)
expectType<GetQueryError<typeof pg, "select count(distinct *) from users">>(
	toBe<DbtyperError<1007, "Unexpected token at: DISTINCT *">>(),
)
expectType<GetQueryError<typeof lite, "select count(distinct *) from users">>(
	toBe<DbtyperError<1007, "Unexpected token at: DISTINCT *">>(),
)
