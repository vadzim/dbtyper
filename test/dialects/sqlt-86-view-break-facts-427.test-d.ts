// SQLT-86, SQLT-84 (#427): a view's break state kept as facts (sources dropped and not created again, names a
// re-created source lacks, arm widths) and its reason derived from all of them. Twin against real SQLite:
// test/runtime/sqlt-86-view-break-facts-427.test.ts.
import { sqlMigrations, type GetApplyError, type GetQueryError } from "../../src/core/sql-database.ts"
import type { DbtyperError } from "../../src/dbtyper-error.ts"
import { sqliteMockDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

const sqlite = () => sqlMigrations({ driver: sqliteMockDriver })

// SQLT-86: two dropped sources; creating one again leaves the view broken by the other
const _two = sqlite().apply(
	`create table t (a text); create table u (b text); create view v as select a, b from t, u; drop table t; drop table u; create table u (b text);`,
)
expectType<GetQueryError<ReturnType<typeof _two.database>, `select * from v`>>(
	toBe<DbtyperError<3914, "View v can no longer be read: no such table: main.t">>(),
)
// SQLT-86: and once both are back, it reads
const _both = _two.apply(`create table t (a text);`)
const _r1 = await _both.database().query(`select * from v`)
expectType<typeof _r1>(toBe<{ a: string | null; b: string | null }[]>())

// SQLT-86: a source created again that lacks a name, and another still dropped: the dropped one is named
const _mix = sqlite().apply(
	`create table t (a text); create table u (b text); create view v as select a, b from t, u; drop table u; drop table t; create table t (q text);`,
)
expectType<GetQueryError<ReturnType<typeof _mix.database>, `select * from v`>>(
	toBe<DbtyperError<3914, "View v can no longer be read: no such table: main.u">>(),
)
// SQLT-86: once that one is back, the missing name is the reason
const _mix2 = _mix.apply(`create table u (b text);`)
expectType<GetQueryError<ReturnType<typeof _mix2.database>, `select * from v`>>(
	toBe<DbtyperError<3914, "View v can no longer be read: no such column: a">>(),
)
// SQLT-86: an ADD COLUMN of the missing name makes the view read again
const _mix3 = _mix2.apply(`alter table t add column a text;`)
const _r2 = await _mix3.database().query(`select * from v`)
expectType<typeof _r2>(toBe<{ a: string | null; b: string | null }[]>())

// SQLT-86: a dropped view replaced by a table of that name: the views over it read again
const _vt = sqlite().apply(
	`create table t (a text); create view v0 as select a from t; create view v as select * from v0; drop view v0; create table v0 (a text);`,
)
const _r3 = await _vt.database().query(`select * from v`)
expectType<typeof _r3>(toBe<{ a: string | null }[]>())
expectType<GetApplyError<typeof _vt, `alter table t rename column a to z`>>(toBe<null>())

// SQLT-86, SQLT-84: a dropped table replaced by a view: `*` takes the view's columns
const _tv = sqlite().apply(
	`create table t (a text, b text); create view v as select * from t; drop table t; create view t as select 1 as x;`,
)
const _r4 = await _tv.database().query(`select * from v`)
expectType<typeof _r4>(toBe<{ x: number }[]>())

// SQLT-86: a dropped view created again without a name the view reads: no such column
const _vl = sqlite().apply(
	`create table t (a text, b text); create view v0 as select a from t; create view v as select a from v0; drop view v0; create view v0 as select b from t;`,
)
expectType<GetQueryError<ReturnType<typeof _vl.database>, `select * from v`>>(
	toBe<DbtyperError<3914, "View v can no longer be read: no such column: a">>(),
)
expectType<GetApplyError<typeof _vl, `alter table t rename column b to c`>>(
	toBe<DbtyperError<3915, "ALTER TABLE t: view v can no longer be read: no such column: a">>(),
)
