// PGT-55, PGT-56, PGT-64 (types only), #376: `CREATE EXTENSION vector` makes pgvector's types known; they are `string`.
import type { DbtyperError, Errors, FormatError } from "../../src/dbtyper-error.ts"
import { sqlMigrations, type GetApplyError } from "../../src/core/sql-database.ts"
import { mockDriver, sqliteDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

type Code<E> = E extends { __sql_parser_error_code__: infer C } ? C : never

const table = `create table items (id int primary key, v vector(3) not null, h halfvec(3), s sparsevec(5), vs vector(3)[], bits bit(3) not null);`
const withExt = sqlMigrations({ driver: mockDriver }).apply(`create extension if not exists vector;`).apply(table)
const withSchema = sqlMigrations({ driver: mockDriver })
	.apply(`create extension vector with schema extensions version '0.7.0' cascade;`)
	.apply(table)
const _noExt = sqlMigrations({ driver: mockDriver }).apply(`create table t (id int);`)
const _otherExt = sqlMigrations({ driver: mockDriver }).apply(`create extension pgcrypto;`)

const _q = await withExt.database().query(`select v, h, s, vs, bits from items`)
expectType<typeof _q>(
	toBe<{ v: string; h: string | null; s: string | null; vs: readonly string[] | null; bits: string }[]>(),
)
const _q2 = await withSchema.database().query(`select v from items`)
expectType<typeof _q2>(toBe<{ v: string }[]>())

// PGT-55: without the statement the type is 3660, a cast too, and another extension does not count
expectType<Code<GetApplyError<typeof _noExt, typeof table>>>(toBe<3660>())
expectType<Code<GetApplyError<typeof _otherExt, typeof table>>>(toBe<3660>())
expectType<Code<GetApplyError<typeof _noExt, `create table c (h halfvec(2))`>>>(toBe<3660>())
expectType<Code<GetApplyError<typeof _noExt, `create table c (s sparsevec)`>>>(toBe<3660>())
expectType<GetApplyError<typeof withExt, `create table c (h halfvec(2))`>>(toBe<null>())

// PGT-64: in a SQLite chain the names get their affinity (NUMERIC)
const sl = sqlMigrations({ driver: sqliteDriver }).apply(`create table v (e vector(3), q tsquery)`).database()
const _s = await sl.query(`select e, q from v`)
expectType<typeof _s>(toBe<{ e: number | string | null; q: number | string | null }[]>())

// PGT-57: the message of 3661 (used by the operators of #377 and #379)
expectType<FormatError<Errors["PGVECTOR_OPERATOR_OPERANDS"], ["<=>", "vector", "text"]>>(
	toBe<DbtyperError<3661, "Operator <=> does not take vector and text">>(),
)
