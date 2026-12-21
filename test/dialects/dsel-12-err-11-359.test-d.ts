// #359 Checks DSEL-12 and ERR-11 (verification/dialects.md, errors.md): the first other-dialect error wins, else the first error in text order.
import { sqlMigrations, type GetQueryError } from "../../src/core/sql-database.ts"
import type { DbtyperError } from "../../src/dbtyper-error.ts"
import { mockDriver, sqliteMockDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

const ddl = `create table users (id integer not null, name text);`
const _pg = sqlMigrations({ driver: mockDriver }).apply(ddl).database()
const _lite = sqlMigrations({ driver: sqliteMockDriver }).apply(ddl).database()
type Code<E> = E extends DbtyperError<infer C, string> ? C : E

// Check DSEL-12: the other-dialect error (1900) beats the unknown column that comes first
expectType<Code<GetQueryError<typeof _lite, "select nope from users; select id::text from users;">>>(toBe<1900>())
// Check DSEL-12: without an other-dialect construct the first error is reported
expectType<Code<GetQueryError<typeof _lite, "select nope from users; select id from users;">>>(toBe<2300>())
// Check DSEL-12: PostgreSQL chain, 1901 beats an earlier error
expectType<Code<GetQueryError<typeof _pg, "select nope from users; select `id` from users;">>>(toBe<1901>())

// Check ERR-11: one error, the first in text order
expectType<GetQueryError<typeof _pg, "insert users (id) values (1); select 42;">>(
	toBe<DbtyperError<1200, "Expected INTO after INSERT">>(),
)
expectType<GetQueryError<typeof _lite, "insert users (id) values (1); select 42;">>(
	toBe<DbtyperError<1200, "Expected INTO after INSERT">>(),
)
expectType<GetQueryError<typeof _pg, "create schema myschema trailing; select 42;">>(
	toBe<DbtyperError<1105, "Expected semicolon after schema name in CREATE SCHEMA">>(),
)
