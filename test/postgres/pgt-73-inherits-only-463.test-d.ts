// Check PGT-73, ONLY / RENAME TO / DROP TABLE part (verification/postgres.md, spec e0d9ade).
// Confirmed on PostgreSQL 16 (#463): ONLY ADD/RENAME/ALTER TYPE on a parent with children is refused ("column must be added to child
// tables too", "inherited column ... must be renamed / changed in child tables too"); ONLY DROP COLUMN leaves the child's column;
// RENAME TO keeps the children; DROP TABLE without CASCADE is refused, a joint drop and CASCADE remove the children.
// Codes: 3219 (ALTER clash text), 3220 (DROP TABLE of a parent), 3221 (ALTER TABLE ONLY).
import { sqlMigrations, type GetApplyError } from "../../src/core/sql-database.ts"
import { mockDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"
import type { ErrorCode, ErrorMessage } from "../test-utils/error-test-utils.ts"

const _base = sqlMigrations({ driver: mockDriver })
	.apply(`create table base (id bigint primary key, at timestamptz not null default now());`)
	.apply(`create table ev (kind text, id bigint) inherits (base);`)

// ❌ ERROR: PGT-73 3221 ALTER TABLE ONLY ADD COLUMN on a parent with children
const _onlyAdd = `alter table only base add column x text;` as const
expectType<ErrorCode<GetApplyError<typeof _base, typeof _onlyAdd>>>(toBe<3221>())
expectType<ErrorMessage<GetApplyError<typeof _base, typeof _onlyAdd>>>(
	toBe<"ALTER TABLE ONLY base: ADD COLUMN x must reach its child tables (ev); leave out ONLY">(),
)

// ❌ ERROR: PGT-73 3221 ALTER TABLE ONLY RENAME COLUMN
const _onlyRename = `alter table only base rename column at to seen;` as const
expectType<ErrorCode<GetApplyError<typeof _base, typeof _onlyRename>>>(toBe<3221>())
expectType<ErrorMessage<GetApplyError<typeof _base, typeof _onlyRename>>>(
	toBe<"ALTER TABLE ONLY base: RENAME COLUMN at must reach its child tables (ev); leave out ONLY">(),
)

// ❌ ERROR: PGT-73 3221 ALTER TABLE ONLY ALTER COLUMN TYPE
const _onlyType = `alter table only base alter column at type date;` as const
expectType<ErrorCode<GetApplyError<typeof _base, typeof _onlyType>>>(toBe<3221>())
expectType<ErrorMessage<GetApplyError<typeof _base, typeof _onlyType>>>(
	toBe<"ALTER TABLE ONLY base: ALTER COLUMN at TYPE must reach its child tables (ev); leave out ONLY">(),
)

// ✅ SUCCESS: PGT-73 ONLY DROP COLUMN drops the column from the parent only; the child keeps it as its own
const _onlyDrop = _base.apply(`alter table only base drop column at;`).database()
const _evAt = await _onlyDrop.query(`select at from ev`)
expectType<typeof _evAt>(toBe<Array<{ at: Date }>>())
// ❌ ERROR: PGT-73 the parent lost the column
// @ts-expect-error
await _onlyDrop.query(`select at from base`)

// ✅ SUCCESS: PGT-73 ONLY on a table without children changes nothing
const _lone = sqlMigrations({ driver: mockDriver })
	.apply(`create table lone (a int);`)
	.apply(`alter table only lone add column z int;`)
	.database()
const _z = await _lone.query(`select z from lone`)
expectType<typeof _z>(toBe<Array<{ z: number | null }>>())

// ✅ SUCCESS: PGT-73 RENAME TO keeps the children inheriting from the new name
const _renamedParent = _base
	.apply(`alter table base rename to b2;`)
	.apply(`alter table b2 add column y text;`)
	.database()
const _y = await _renamedParent.query(`select y from ev`)
expectType<typeof _y>(toBe<Array<{ y: string | null }>>())

// ❌ ERROR: PGT-73 3220 DROP TABLE of a parent without CASCADE
const _renamedMig = _base.apply(`alter table base rename to b2;`)
const _dropParent = `drop table b2;` as const
expectType<ErrorCode<GetApplyError<typeof _renamedMig, typeof _dropParent>>>(toBe<3220>())
expectType<ErrorMessage<GetApplyError<typeof _renamedMig, typeof _dropParent>>>(
	toBe<"Table b2 has child tables (ev); drop them first or use CASCADE">(),
)

// ✅ SUCCESS: PGT-73 dropping the parent and every child in one statement
const _dropBoth = _renamedMig.apply(`drop table b2, ev;`).database()
// @ts-expect-error
await _dropBoth.query(`select id from ev`)
// @ts-expect-error
await _dropBoth.query(`select id from b2`)

// ✅ SUCCESS: PGT-73 DROP TABLE CASCADE drops the children too
const _dropCascade = _renamedMig.apply(`drop table b2 cascade;`).database()
// @ts-expect-error
await _dropCascade.query(`select id from ev`)

// ❌ ERROR: PGT-73 3219 ALTER ADD COLUMN type clash names the ALTER (text of e0d9ade)
const _merge = sqlMigrations({ driver: mockDriver })
	.apply(`create table base (id bigint primary key);`)
	.apply(`create table ev (kind text) inherits (base);`)
const _clash = `alter table base add column kind integer;` as const
expectType<ErrorCode<GetApplyError<typeof _merge, typeof _clash>>>(toBe<3219>())
expectType<ErrorMessage<GetApplyError<typeof _merge, typeof _clash>>>(
	toBe<"ALTER TABLE base ADD COLUMN kind: child table ev has kind of type text, not integer">(),
)

// ✅ SUCCESS: PGT-73 (#463) DROP COLUMN plus ADD COLUMN of one name in one ALTER is a new column, not a retype (PG 16: child gets the new nullable column)
const _dropAdd = _base.apply(`alter table base drop column at, add column at text;`).database()
const _newAt = await _dropAdd.query(`select at from ev`)
expectType<typeof _newAt>(toBe<Array<{ at: string | null }>>())

// ✅ SUCCESS: PGT-73 (#463) a child renamed away: a new table with its old name gets no ALTER of the parent
const _renamedChild = _base
	.apply(`alter table ev rename to ev2;`)
	.apply(`create table ev (z int);`)
	.apply(`alter table base add column q text;`)
	.database()
const _q2 = await _renamedChild.query(`select q from ev2`)
expectType<typeof _q2>(toBe<Array<{ q: string | null }>>())
// ❌ ERROR: PGT-73 (#463) the new `ev` is not a child
// @ts-expect-error
await _renamedChild.query(`select q from ev`)

// ❌ ERROR: PGT-73 (#463) a child dropped: a new table with its name gets no ALTER of the parent
const _droppedChild = _base
	.apply(`drop table ev;`)
	.apply(`create table ev (z int);`)
	.apply(`alter table base add column q text;`)
	.database()
// @ts-expect-error
await _droppedChild.query(`select q from ev`)
