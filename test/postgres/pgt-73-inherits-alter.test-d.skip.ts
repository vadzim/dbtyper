// Check PGT-73, parent-ALTER part (verification/postgres.md, spec 3e08471). Skipped until #459 is implemented.
// ALTER TABLE on the parent reaches the children: ADD, RENAME, ALTER TYPE; DROP COLUMN spares a column the child declared itself.
import { sqlMigrations, type GetApplyError } from "../../src/core/sql-database.ts"
import { mockDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"
import type { ErrorCode } from "../test-utils/error-test-utils.ts"

const _base = sqlMigrations({ driver: mockDriver })
	.apply(`create table base (id bigint primary key, at timestamptz not null default now());`)
	.apply(`create table ev (kind text, id bigint) inherits (base);`)

// ✅ SUCCESS: PGT-73 ADD COLUMN on the parent reaches the child
const _added = _base.apply(`alter table base add column src text;`).database()
const _src = await _added.query(`select src from ev`)
expectType<typeof _src>(toBe<Array<{ src: string | null }>>())

// ✅ SUCCESS: PGT-73 RENAME COLUMN on the parent reaches the child
const _renamed = _base.apply(`alter table base rename column at to seen;`).database()
const _seen = await _renamed.query(`select seen from ev`)
expectType<typeof _seen>(toBe<Array<{ seen: Date }>>())

// ✅ SUCCESS: PGT-73 ALTER COLUMN TYPE on the parent reaches the child
const _retyped = _base.apply(`alter table base alter column at type date;`).database()
const _at = await _retyped.query(`select at from ev`)
expectType<typeof _at>(toBe<Array<{ at: Date }>>())

// ✅ SUCCESS: PGT-73 ADD COLUMN merges into the child's own column of the same type
const _merge = sqlMigrations({ driver: mockDriver })
	.apply(`create table base (id bigint primary key);`)
	.apply(`create table ev (kind text) inherits (base);`)
	.apply(`alter table base add column kind text;`)
	.database()
const _kind = await _merge.query(`select kind from ev`)
expectType<typeof _kind>(toBe<Array<{ kind: string | null }>>())

// ❌ ERROR: PGT-73 ADD COLUMN of another type than the child's column → 3219
const _clash = `alter table base add column kind integer;` as const
expectType<ErrorCode<GetApplyError<typeof _merge, typeof _clash>>>(toBe<3219>())

// DROP COLUMN on the parent: inherited `at` leaves the child, `id` (declared in ev) stays
const _dropped = _base.apply(`alter table base drop column at;`).database()

// ❌ ERROR: PGT-73 dropped inherited column
// @ts-expect-error
await _dropped.query(`select at from ev`)

// ✅ SUCCESS: PGT-73 `id` declared in the child survives
const _id = await _dropped.query(`select id from ev`)
expectType<typeof _id>(toBe<Array<{ id: string }>>())
