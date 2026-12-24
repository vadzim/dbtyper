// SQLT-86 (#419, by the implementer): 3914 for a set operation inside a CTE or subquery, and for a view that reads a
// view that can no longer be read. The real-engine side, with the same chains: test/runtime/sqlt-86-view-breaks.test.ts.
import { sqlMigrations, type GetApplyError, type GetQueryError } from "../../src/core/sql-database.ts"
import type { DbtyperError } from "../../src/dbtyper-error.ts"
import { sqliteMockDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

type T = string | null
type Unread<V extends string, Why extends string> = DbtyperError<3914, `View ${V} can no longer be read: ${Why}`>

const m = sqlMigrations({ driver: sqliteMockDriver }).apply(`create table t (a text, b text);`)
const add = `alter table t add column c text;`

// SQLT-86: a set operation inside a subquery in FROM, a CTE, a scalar or IN subquery, an EXISTS
const _s1 = m
	.apply(`create view w as select * from (select * from t union select a, b from t) x;`)
	.apply(add)
	.database()
expectType<GetQueryError<typeof _s1, `select * from w`>>(
	toBe<Unread<"w", "SELECTs to the left and right of UNION do not have the same number of result columns">>(),
)
const _s2 = m
	.apply(`create view w as with c as (select * from t union all select a, b from t) select * from c;`)
	.apply(add)
	.database()
expectType<GetQueryError<typeof _s2, `select * from w`>>(
	toBe<Unread<"w", "SELECTs to the left and right of UNION ALL do not have the same number of result columns">>(),
)
const _s3 = m
	.apply(`create view w as select a from t where a in (select a from (select * from t union select a, b from t) y);`)
	.apply(add)
	.database()
expectType<GetQueryError<typeof _s3, `select * from w`>>(
	toBe<Unread<"w", "SELECTs to the left and right of UNION do not have the same number of result columns">>(),
)
const _s4 = m
	.apply(`create view w as select (select count(*) from (select * from t union select a, b from t)) as n;`)
	.apply(add)
	.database()
expectType<GetQueryError<typeof _s4, `select * from w`>>(
	toBe<Unread<"w", "SELECTs to the left and right of UNION do not have the same number of result columns">>(),
)
const _s5 = m
	.apply(`create view w as select a from t where exists (select * from t union select a, b from t);`)
	.apply(add)
	.database()
expectType<GetQueryError<typeof _s5, `select * from w`>>(
	toBe<Unread<"w", "SELECTs to the left and right of UNION do not have the same number of result columns">>(),
)
// SQLT-86: a CTE the select does not read, and nested arms that widen alike, still read
const _s6 = m
	.apply(`create view w as with c as (select * from t union all select a, b from t) select a from t;`)
	.apply(add)
	.database()
const _w6 = await _s6.query(`select * from w`)
expectType<typeof _w6>(toBe<{ a: T }[]>())
const _s7 = m.apply(`create view w as select * from (select * from t union select * from t) x;`).apply(add).database()
const _w7 = await _s7.query(`select * from w`)
expectType<typeof _w7>(toBe<{ a: T; b: T; c: T }[]>())
// SQLT-86: the nested arms follow RENAME TO
const _s8 = m
	.apply(`create view w as select * from (select * from t union select a, b from t) x;`)
	.apply(`alter table t rename to t2; alter table t2 add column c text;`)
	.database()
expectType<GetQueryError<typeof _s8, `select * from w`>>(
	toBe<Unread<"w", "SELECTs to the left and right of UNION do not have the same number of result columns">>(),
)
// (a top-level set operation too: its arms lost their tuples at RENAME TO, so the ADD after it was missed)
const _s10 = m
	.apply(`create view w as select * from t union select a, b from t;`)
	.apply(`alter table t rename to t2; alter table t2 add column c text;`)
	.database()
expectType<GetQueryError<typeof _s10, `select * from w`>>(
	toBe<Unread<"w", "SELECTs to the left and right of UNION do not have the same number of result columns">>(),
)

// SQLT-86: a view over a view that can no longer be read fails, naming that view (FROM, `*`, a WHERE subquery, a
// view over that view)
const listed = m.apply(
	`create view v (x, y) as select * from t;
	 create view w as select * from v;
	 create view w2 as select 1 as one from v;
	 create view w3 as select a from t where a in (select x from v);
	 create view w4 as select * from w;`,
)
const _l = listed.apply(add).database()
type ListBroken = Unread<"v", "expected 2 columns but got 3">
expectType<GetQueryError<typeof _l, `select * from v`>>(toBe<ListBroken>())
expectType<GetQueryError<typeof _l, `select * from w`>>(toBe<ListBroken>())
expectType<GetQueryError<typeof _l, `select * from main.w2`>>(toBe<ListBroken>())
expectType<GetQueryError<typeof _l, `select * from w3`>>(toBe<ListBroken>())
expectType<GetQueryError<typeof _l, `select * from w4`>>(toBe<ListBroken>())
// SQLT-86: SQLite accepts a CREATE VIEW over it; the new view cannot be read either
const _l2 = listed.apply(add).apply(`create view w5 as select * from v;`).database()
expectType<GetQueryError<typeof _l2, `select * from w5`>>(toBe<ListBroken>())
// SQLT-86: when the view reads again, so do the views over it
const _l3 = listed.apply(add).apply(`alter table t drop column c;`).database()
const _w = await _l3.query(`select * from w4`)
expectType<typeof _w>(toBe<{ x: T; y: T }[]>())

// SQLT-86: a view read by name in an arm of a set operation (a view column follows nothing, which once made the arm
// a `*` of every table and stopped every later ALTER from breaking a view)
const _a = m
	.apply(
		`create view v (x, y) as select * from t;
		 create view w as select x from v union select a from t;
		 create view w2 as with c as (select a from t except select x from v) select * from c;`,
	)
	.apply(add)
	.database()
expectType<GetQueryError<typeof _a, `select * from w`>>(toBe<ListBroken>())
expectType<GetQueryError<typeof _a, `select * from w2`>>(toBe<ListBroken>())
// SQLT-86: the views a read view reads are looked up as they are now (dropped and created again over `v`)
const _n = m
	.apply(
		`create view v (x, y) as select * from t; create view v2 as select * from t; create view w as select * from v2;
		 drop view v2; create view v2 as select * from v;`,
	)
	.apply(add)
	.database()
expectType<GetQueryError<typeof _n, `select * from w`>>(toBe<ListBroken>())

// SQLT-86: a union view, and a view whose table was re-created without a column it names
const _u = m
	.apply(`create view v as select * from t union select a, b from t; create view w as select * from v;`)
	.apply(add)
	.database()
expectType<GetQueryError<typeof _u, `select * from w`>>(
	toBe<Unread<"v", "SELECTs to the left and right of UNION do not have the same number of result columns">>(),
)
const _r = m
	.apply(`create view v as select a from t; create view w as select * from v;`)
	.apply(`drop table t; create table t (q integer);`)
	.database()
expectType<GetQueryError<typeof _r, `select * from w`>>(toBe<Unread<"v", "no such column: a">>())
expectType<GetApplyError<typeof m, `create view v as select * from t; create view w as select * from v;`>>(toBe<null>())
