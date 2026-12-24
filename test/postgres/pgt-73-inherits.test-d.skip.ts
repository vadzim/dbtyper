// Check PGT-73, CREATE TABLE part (verification/postgres.md, spec 3e08471). Skipped until #458 (INHERITS) is implemented.
// A child gets the parent's columns (merged by name, parent position, NOT NULL and defaults kept); a type clash is 3219;
// a SQLite chain has no INHERITS: 1900.
import { sqlMigrations, type GetApplyError, type GetQueryError } from "../../src/core/sql-database.ts"
import { mockDriver, sqliteDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"
import type { ErrorCode } from "../test-utils/error-test-utils.ts"

const _chain = sqlMigrations({ driver: mockDriver })
	.apply(`create table base (id bigint primary key, at timestamptz not null default now());`)
	.apply(`create table ev (kind text, id bigint) inherits (base);`)
const _db = _chain.database()

// ✅ SUCCESS: PGT-73 `id` merged and first, NOT NULL from base, `at` inherited, `kind` nullable
const _rows = await _db.query(`select * from ev`)
expectType<typeof _rows>(toBe<Array<{ id: string; at: Date; kind: string | null }>>())

// ✅ SUCCESS: PGT-73 insert types, `at` keeps its default
await _db.query(`insert into ev (id, kind) values (1, 'x')`)

// ❌ ERROR: PGT-73 insert without `id` → 3300 (NOT NULL is inherited, the primary key is not)
const _noId = `insert into ev (kind) values ('x')` as const
expectType<ErrorCode<GetQueryError<typeof _db, typeof _noId>>>(toBe<3300>())

// ❌ ERROR: PGT-73 type clash with the inherited column → 3219
const _bad = `create table bad (id integer) inherits (base);` as const
expectType<ErrorCode<GetApplyError<typeof _chain, typeof _bad>>>(toBe<3219>())

// ❌ ERROR: PGT-73 SQLite chain → 1900
const _lite = sqlMigrations({ driver: sqliteDriver }).apply(`create table base (id integer primary key);`)
const _c = `create table c (a text) inherits (base);` as const
expectType<ErrorCode<GetApplyError<typeof _lite, typeof _c>>>(toBe<1900>())
