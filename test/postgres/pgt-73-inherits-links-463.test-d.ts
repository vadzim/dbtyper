// PGT-73 (#463): implementer's tests next to the Check tests of pgt-73-inherits-only-463.test-d.ts: grandchildren,
// SET DATA TYPE under ONLY, and a child dropped together with its parent in either order.
import { sqlMigrations, type GetApplyError } from "../../src/core/sql-database.ts"
import { mockDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"
import type { ErrorCode, ErrorMessage } from "../test-utils/error-test-utils.ts"

const _tree = sqlMigrations({ driver: mockDriver })
	.apply(`create table p (id bigint not null);`)
	.apply(`create table c (a text) inherits (p);`)
	.apply(`create table g (b text) inherits (c);`)
	.apply(`create table d (e text) inherits (p);`)

// ❌ ERROR: PGT-73 3221 names every child; SET DATA TYPE is ALTER COLUMN TYPE
const _setType = `alter table only p alter column id set data type integer;` as const
expectType<ErrorMessage<GetApplyError<typeof _tree, typeof _setType>>>(
	toBe<"ALTER TABLE ONLY p: ALTER COLUMN id TYPE must reach its child tables (c, d); leave out ONLY">(),
)

// ✅ SUCCESS: PGT-73 ONLY with an action that stays on the parent
const _onlyDefault = _tree.apply(`alter table only p alter column id set default 1;`).database()
const _id = await _onlyDefault.query(`select id from g`)
expectType<typeof _id>(toBe<Array<{ id: string }>>())

// ✅ SUCCESS: PGT-73 drop and re-add reaches the grandchild as a new column
const _readd = _tree.apply(`alter table p drop column id, add column id text;`).database()
const _gid = await _readd.query(`select id from g`)
expectType<typeof _gid>(toBe<Array<{ id: string | null }>>())

// ❌ ERROR: PGT-73 3220 lists the children not in the statement
const _dropSome = `drop table p, c;` as const
expectType<ErrorCode<GetApplyError<typeof _tree, typeof _dropSome>>>(toBe<3220>())

// ✅ SUCCESS: PGT-73 children first, parent last, in one statement
const _dropAll = _tree.apply(`drop table g, c, d, p;`).database()
// @ts-expect-error
await _dropAll.query(`select id from p`)

// ✅ SUCCESS: PGT-73 CASCADE drops the grandchild too; a new `g` is no child of anything
const _cascade = _tree
	.apply(`drop table c cascade;`)
	.apply(`create table g (z int);`)
	.apply(`alter table p add column q text;`)
	.database()
// @ts-expect-error
await _cascade.query(`select q from g`)
const _dq = await _cascade.query(`select q from d`)
expectType<typeof _dq>(toBe<Array<{ q: string | null }>>())

// ❌ ERROR: PGT-73 3219: drop and re-add on one parent while the other parent still gives the child its column
const _two = sqlMigrations({ driver: mockDriver })
	.apply(`create table p (a text);`)
	.apply(`create table q (a text);`)
	.apply(`create table c (z int) inherits (p, q);`)
const _readdOther = `alter table p drop column a, add column a integer;` as const
expectType<ErrorCode<GetApplyError<typeof _two, typeof _readdOther>>>(toBe<3219>())

// ✅ SUCCESS: PGT-73 DROP CONSTRAINT and ADD EXCLUDE are no column actions under ONLY
const _cons = sqlMigrations({ driver: mockDriver })
	.apply(`create table p (a int, constraint pk primary key (a));`)
	.apply(`create table c (z int) inherits (p);`)
	.apply(`alter table only p drop constraint pk;`)
	.database()
const _ca = await _cons.query(`select a from c`)
expectType<typeof _ca>(toBe<Array<{ a: number }>>())
