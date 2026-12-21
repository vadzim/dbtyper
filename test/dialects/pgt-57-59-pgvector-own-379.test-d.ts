// PGT-57, PGT-59, PGT-64 (#379): the extension gate of operators and functions, SQLite's 1900 for the distance operators.
import { sqlMigrations, type GetQueryError } from "../../src/core/sql-database.ts"
import type { DbtyperError } from "../../src/dbtyper-error.ts"
import { mockDriver, sqliteDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

type Code<E> = E extends DbtyperError<infer C, string> ? C : E

// bit operators and the functions need CREATE EXTENSION vector even when no pgvector column is read (3660)
const _noExt = sqlMigrations({ driver: mockDriver }).apply(`create table b (x bit(3) not null)`).database()
expectType<Code<GetQueryError<typeof _noExt, `select x <~> x as d from b`>>>(toBe<3660>())
expectType<Code<GetQueryError<typeof _noExt, `select hamming_distance(x, x) as d from b`>>>(toBe<3660>())

// PGT-57: a vector with <~> is 3661; PGT-59: halfvec + vector is halfvec; vector + text is 2501
const db = sqlMigrations({ driver: mockDriver })
	.apply(`create extension vector`)
	.apply(`create table v (a vector(3) not null, h halfvec(3) not null, s sparsevec(3), t text not null)`)
	.database()
expectType<Code<GetQueryError<typeof db, `select a <~> a as d from v`>>>(toBe<3661>())
expectType<Code<GetQueryError<typeof db, `select a + t as d from v`>>>(toBe<2501>())
const _r = await db.query(`select h + a as x, s <-> s as y, a <-> $1 as z from v`, ["[1,2,3]"])
expectType<typeof _r>(toBe<{ x: string; y: number | null; z: number }[]>())

// PGT-64: the distance operators are 1900 in SQLite
const _lite = sqlMigrations({ driver: sqliteDriver }).apply(`create table t (id integer, body text)`).database()
expectType<Code<GetQueryError<typeof _lite, `select body <=> body as d from t`>>>(toBe<1900>())
expectType<Code<GetQueryError<typeof _lite, `select body <-> body as d from t`>>>(toBe<1900>())
