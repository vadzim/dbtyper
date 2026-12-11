// #328 (PGT-29): round(x, n) / trunc(x, n) exist only for numeric: a double precision or real first argument is error 3650.
import { sqlMigrations, type GetQueryError } from "../../src/core/sql-database.ts"
import type { DbtyperError } from "../../src/dbtyper-error.ts"
import { mockDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

const pg = sqlMigrations({ driver: mockDriver })
	.apply(`create table a (f double precision not null, r real, n numeric not null, q integer not null);`)
	.database()
const _msg =
	"round(x, n) and trunc(x, n) exist only for numeric; cast the first argument, e.g. round(x::numeric, 2)" as const
const _bad1 = `select round(f, 2) as r from a` as const
const _bad2 = `select trunc(r, 1) as r from a` as const
expectType<GetQueryError<typeof pg, typeof _bad1>>(toBe<DbtyperError<3650, typeof _msg>>())
expectType<GetQueryError<typeof pg, typeof _bad2>>(toBe<DbtyperError<3650, typeof _msg>>())

// the cast and the numeric / integer arguments stay fine
const _ok = await pg.query(`select round(f::numeric, 2) as a, trunc(n, 1) as b, round(q, 2) as c, round(f) as d from a`)
expectType<typeof _ok>(toBe<{ a: string; b: string; c: string; d: number }[]>())
