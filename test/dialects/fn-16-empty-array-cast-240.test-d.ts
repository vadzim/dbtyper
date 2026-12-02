// #240: an empty `ARRAY[]` under a cast to an array type takes the cast's type, as PostgreSQL does
// (Prisma `String[] @default([])` and drizzle-kit `.default([])` emit `DEFAULT ARRAY[]::text[]`).
// FN-16: a bare `ARRAY[]` (or one cast to a non-array type) stays error 3000.
import { sqlMigrations, type GetApplyError, type GetQueryError } from "../../src/core/sql-database.ts"
import type { DbtyperError } from "../../src/dbtyper-error.ts"
import { mockDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

type Code<E> = E extends DbtyperError<infer C, string> ? C : E

const _chain = sqlMigrations({ driver: mockDriver })
	.apply(`create table e (id int primary key, xs text[] default ARRAY[]::text[]);`)
	.apply(`alter table e add column ys text[] not null default ARRAY[]::text[];`)
	.apply(`alter table e add column zs int[] not null default cast(array[] as integer[]);`)
const _db = _chain.database()

const _r1 = await _db.query(`select xs, ys, zs from e`)
expectType<typeof _r1>(toBe<{ xs: readonly string[] | null; ys: readonly string[]; zs: readonly number[] }[]>())
const _r2 = await _db.query(`select array[]::text[] as a, cast(array[] as bigint[]) as b`)
expectType<typeof _r2>(toBe<{ a: readonly string[]; b: readonly string[] }[]>())
const _r3 = await _db.query(`select id from e where xs = array[]::text[]`)
expectType<typeof _r3>(toBe<{ id: number }[]>())

// FN-16: still 3000 without a cast to an array type
expectType<Code<GetQueryError<typeof _db, `select array[] as x`>>>(toBe<3000>())
expectType<Code<GetQueryError<typeof _db, `select array[]::text as x`>>>(toBe<3000>())
type _ApplyErr = Code<GetApplyError<typeof _chain, `alter table e add column ws text[] default array[];`>>
expectType<_ApplyErr>(toBe<3000>())
