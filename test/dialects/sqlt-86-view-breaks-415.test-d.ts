// SQLT-86 over its domain (#415, by the implementer): the ALTERs SQLite rejects because of a view (3912, 3913), the
// views it can no longer read (3914), and `*` views over a re-created table (SCHEMA-Q6). The real-engine side, with
// the same chains: test/runtime/sqlt-86-view-breaks.test.ts. The Check lines: sqlt-86-view-alter-errors-415.
import { sqlMigrations, type GetApplyError, type GetQueryError } from "../../src/core/sql-database.ts"
import type { DbtyperError } from "../../src/dbtyper-error.ts"
import { mockDriver, sqliteMockDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

type T = string | null
type Through<V extends string> = DbtyperError<
	3912,
	`ALTER TABLE t RENAME COLUMN a: view ${V} reads a through a view, CTE or subquery`
>
type Uses<V extends string, C extends string = "b"> = DbtyperError<
	3913,
	`ALTER TABLE t DROP COLUMN ${C}: view ${V} uses ${C}`
>
type Unread<V extends string, Why extends string> = DbtyperError<3914, `View ${V} can no longer be read: ${Why}`>

const m = sqlMigrations({ driver: sqliteMockDriver }).apply(
	`create table t (id integer primary key, a text, b integer); create table u (id integer, b integer);`,
)

// SQLT-86: 3912 through a view (a bare reference or a `*` there), a CTE, a subquery (in an expression, in WHERE)
const _r1 = m.apply(`create view v as select a from t; create view w as select a from v;`)
expectType<GetApplyError<typeof _r1, `alter table t rename column a to z`>>(toBe<Through<"w">>())
const _r2 = m.apply(`create view v as select * from t; create view w as select a from v;`)
expectType<GetApplyError<typeof _r2, `alter table t rename column a to z`>>(toBe<Through<"w">>())
const _r3 = m.apply(`create view w as with c as (select a from t) select a from c;`)
expectType<GetApplyError<typeof _r3, `alter table t rename column a to z`>>(toBe<Through<"w">>())
const _r4 = m.apply(`create view w as select upper(x.a) from (select a from t) x;`)
expectType<GetApplyError<typeof _r4, `alter table t rename column a to z`>>(toBe<Through<"w">>())
const _r5 = m.apply(`create view w as select id from t where a in (select a from (select a from t) y);`)
expectType<GetApplyError<typeof _r5, `alter table t rename column a to z`>>(toBe<Through<"w">>())
// SQLT-86: an alias keeps the inner name, a `*` over the view re-expands: both rename fine
const _r6 = m.apply(`create view w as select a from (select a as a from t) x;`)
expectType<GetApplyError<typeof _r6, `alter table t rename column a to z`>>(toBe<null>())
const _r7 = m.apply(`create view v as select a from t; create view w as select * from v;`)
expectType<GetApplyError<typeof _r7, `alter table t rename column a to z`>>(toBe<null>())

// SQLT-86: 3913 for a name in WHERE (any case), in an expression, in a later arm, through a view's `*`
const _d1 = m.apply(`create view w as select id from t where B > 0;`)
expectType<GetApplyError<typeof _d1, `alter table t drop column b`>>(toBe<Uses<"w">>())
const _d2 = m.apply(`create view w as select id, length(b) + 1 as n from t;`)
expectType<GetApplyError<typeof _d2, `alter table t drop column b`>>(toBe<Uses<"w">>())
const _d3 = m.apply(`create view w as select id from t union select b from t;`)
expectType<GetApplyError<typeof _d3, `alter table t drop column b`>>(toBe<Uses<"w">>())
const _d4 = m.apply(`create view v as select * from t; create view w as select a from v;`)
expectType<GetApplyError<typeof _d4, `alter table t drop column a`>>(toBe<Uses<"w", "a">>())
// SQLT-86: another table's column of that name, an alias of that name, or the column under `*`: no 3913
const _d5 = m.apply(`create view w as select t.id from t join u on u.b = t.id;`)
expectType<GetApplyError<typeof _d5, `alter table t drop column b`>>(toBe<null>())
const _d6 = m.apply(`create view w as select id, a b from t; create view k as select * from t;`)
expectType<GetApplyError<typeof _d6, `alter table t drop column b`>>(toBe<null>())
// SQLT-86: the uses follow RENAME COLUMN and RENAME TO
const _d7 = m.apply(
	`create view w as select id from t where b > 0; alter table t rename column b to c; alter table t rename to t2;`,
)
expectType<GetApplyError<typeof _d7, `alter table t2 drop column c`>>(
	toBe<DbtyperError<3913, "ALTER TABLE t2 DROP COLUMN c: view w uses c">>(),
)

// SQLT-86: 3914 when one arm of a set operation widens, or a `*` under a column list narrows; matching again reads
const _b1 = m
	.apply(`create view w as select * from t union select id, a, b from t; alter table t add column c text;`)
	.database()
expectType<GetQueryError<typeof _b1, `select * from w`>>(
	toBe<Unread<"w", "SELECTs to the left and right of UNION do not have the same number of result columns">>(),
)
const _b2 = m
	.apply(`create view w as select * from t union select * from t; alter table t add column c text;`)
	.database()
expectType<GetQueryError<typeof _b2, `select * from w`>>(toBe<null>())
const _b3 = m.apply(`create view w (x, y, z) as select * from t; alter table t drop column a;`).database()
expectType<GetQueryError<typeof _b3, `select x from w`>>(toBe<Unread<"w", "expected 3 columns but got 2">>())
const _b4 = m
	.apply(`create view w (x, y, z) as select * from t; alter table t add column c text; alter table t drop column c;`)
	.database()
expectType<GetQueryError<typeof _b4, `select * from w`>>(toBe<null>())
// SQLT-86: a join or a subquery reads the view too
expectType<GetQueryError<typeof _b3, `select 1 from u join main.w on true`>>(
	toBe<Unread<"w", "expected 3 columns but got 2">>(),
)

// SQLT-86, SCHEMA-Q6: after DROP TABLE and CREATE TABLE, `*` takes the new columns (also through a view and next
// to other items, named again as SQLite does); a view naming a lost column or a column list that no longer matches
const _b5 = m
	.apply(
		`create view v as select * from t; create view w as select a from t; create view k as select v.* from v;
		 create view s as select *, 1 as q from t; create view l (x, y, z) as select * from t;
		 drop table t; create table t (q integer, r text not null);`,
	)
	.database()
const _v5 = await _b5.query(`select * from v`)
expectType<typeof _v5>(toBe<{ q: number | null; r: string }[]>())
const _k5 = await _b5.query(`select * from k`)
expectType<typeof _k5>(toBe<{ q: number | null; r: string }[]>())
const _s5 = await _b5.query(`select * from s`)
expectType<typeof _s5>(toBe<{ q: number | null; r: string; "q:1": number }[]>())
expectType<GetQueryError<typeof _b5, `select * from w`>>(toBe<Unread<"w", "no such column: a">>())
expectType<GetQueryError<typeof _b5, `select * from l`>>(toBe<Unread<"l", "expected 3 columns but got 2">>())

// SQLT-86: PostgreSQL views keep their columns: no 3913 (DROP COLUMN there is SCHEMA-29), no 3914
const pg = sqlMigrations({ driver: mockDriver }).apply(
	`create table t (id integer primary key, a text, b integer); create view w (x, y, z) as select * from t;`,
)
const _pg = await pg.apply(`alter table t add column c text;`).database().query(`select * from w`)
expectType<typeof _pg>(toBe<{ x: number; y: T; z: number | null }[]>())

// #415 item 4 (SQLT-84): a name that meets an earlier one case-insensitively gets `:1` at CREATE VIEW, as SQLite
// names it; after a rename it has its own name again
const n1 = sqlMigrations({ driver: sqliteMockDriver }).apply(
	`create table t (id integer primary key, a text, c integer); create view v as select a, c as A from t;`,
)
const _n1 = await n1.database().query(`select * from v`)
expectType<typeof _n1>(toBe<{ a: T; "A:1": number | null }[]>())
const _n2 = await n1.apply(`alter table t rename column a to z`).database().query(`select * from v`)
expectType<typeof _n2>(toBe<{ z: T; A: number | null }[]>())

// #415 item 5: a doubled quote inside a quoted name is one quote (RENAME, ADD COLUMN, CREATE TABLE)
const q1 = sqlMigrations({ driver: sqliteMockDriver })
	.apply(`create table t (id integer primary key, a text); create view v as select a from t;`)
	.apply(`alter table t rename column a to "b""c"; alter table t add column "d""" integer;`)
	.database()
const _q1 = await q1.query(`select * from t`)
expectType<typeof _q1>(toBe<{ id: number; 'b"c': T; 'd"': number | null }[]>())
const _q2 = await q1.query(`select "b""c" from v`)
expectType<typeof _q2>(toBe<{ 'b"c': T }[]>())
