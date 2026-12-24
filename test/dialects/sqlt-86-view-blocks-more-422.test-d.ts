// SQLT-86 (#422, by the implementer): which view blocks a later RENAME TO / RENAME COLUMN / DROP COLUMN (3915) and with
// which reason, and a CTE's or view's column list over a `*`. The real-engine side, with the same chains:
// test/runtime/sqlt-86-view-blocks-422.test.ts.
import { sqlMigrations, type GetApplyError, type GetQueryError } from "../../src/core/sql-database.ts"
import type { DbtyperError } from "../../src/dbtyper-error.ts"
import { sqliteMockDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

const m = sqlMigrations({ driver: sqliteMockDriver }).apply(
	`create table o (p text); create table t (a text); create table u (a text);`,
)
const add = `alter table t add column b text;`
type Ren = `alter table o rename column p to q`
type Blocked<V extends string, Why extends string, T extends string = "o"> = DbtyperError<
	3915,
	`ALTER TABLE ${T}: view ${V} can no longer be read: ${Why}`
>
type SetOp<Op extends string> = `SELECTs to the left and right of ${Op} do not have the same number of result columns`

// SQLT-86: SQLite names the operator of the last pair of adjacent arms that differ
const _o1 = m.apply(`create view v as select * from t union select a from u except select a from u;`).apply(add)
expectType<GetApplyError<typeof _o1, Ren>>(toBe<Blocked<"v", SetOp<"UNION">>>())
const _o2 = m.apply(`create view v as select a from u union select * from t except select a from u;`).apply(add)
expectType<GetApplyError<typeof _o2, Ren>>(toBe<Blocked<"v", SetOp<"EXCEPT">>>())
const _o3 = m.apply(`create view v as select a from u union all select * from t;`).apply(add)
expectType<GetApplyError<typeof _o3, Ren>>(toBe<Blocked<"v", SetOp<"UNION ALL">>>())
const _o4 = m.apply(`create view v as select a from u intersect select * from t;`).apply(add)
expectType<GetApplyError<typeof _o4, Ren>>(toBe<Blocked<"v", SetOp<"INTERSECT">>>())

// SQLT-86: a view's column list over a set operation: the set operation blocks; over a `*` alone, nothing does
const _l1 = m.apply(`create view v (x) as select * from t union select a from u;`).apply(add)
expectType<GetApplyError<typeof _l1, Ren>>(toBe<Blocked<"v", SetOp<"UNION">>>())
expectType<GetQueryError<ReturnType<typeof _l1.database>, `select * from v`>>(
	toBe<
		DbtyperError<
			3914,
			"View v can no longer be read: SELECTs to the left and right of UNION do not have the same number of result columns"
		>
	>(),
)
const _l2 = m.apply(`create view v (x) as select * from t union select * from t;`).apply(add)
expectType<GetApplyError<typeof _l2, Ren>>(toBe<null>())

// SQLT-86: a CTE's column list blocks, before a set operation under it (a set operation whose first arm still fits
// the list: the set operation); a CTE the select does not read: nothing
const _c1 = m
	.apply(`create view v as with c (x) as (select * from t union select a from u) select x from c;`)
	.apply(add)
expectType<GetApplyError<typeof _c1, Ren>>(toBe<Blocked<"v", "table c has 2 values for 1 columns">>())
const _c4 = m
	.apply(`create view v as with c (x) as (select a from u union select * from t) select x from c;`)
	.apply(add)
expectType<GetApplyError<typeof _c4, Ren>>(toBe<Blocked<"v", SetOp<"UNION">>>())
const _c2 = m.apply(`create view v as with c (x) as (select * from t) select 1 as one;`).apply(add)
expectType<GetApplyError<typeof _c2, Ren>>(toBe<null>())
const _c3 = m.apply(`create view v as select a from u where a in (with c (x) as (select * from t) select x from c);`)
expectType<GetApplyError<typeof _c3, `alter table t add column b text`>>(toBe<null>())
expectType<GetApplyError<ReturnType<typeof _c3.apply<typeof add>>, Ren>>(
	toBe<Blocked<"v", "table c has 2 values for 1 columns">>(),
)

// SQLT-86: the first broken view in creation order; a view over a broken view: the broken one; a missing column too
const _f1 = m
	.apply(
		`create view w as select * from u union select * from t; create view v as select * from t union select a from u;`,
	)
	.apply(add)
expectType<GetApplyError<typeof _f1, Ren>>(toBe<Blocked<"w", SetOp<"UNION">>>())
const _f2 = m
	.apply(`create view v as with c (x) as (select * from t) select x from c; create view w as select * from v;`)
	.apply(add)
expectType<GetApplyError<typeof _f2, Ren>>(toBe<Blocked<"v", "table c has 2 values for 1 columns">>())
expectType<GetQueryError<ReturnType<typeof _f2.database>, `select * from w`>>(
	toBe<DbtyperError<3914, "View v can no longer be read: table c has 2 values for 1 columns">>(),
)
const _f3 = m.apply(`create view w as select a from t; drop table t; create table t (q text);`)
expectType<GetApplyError<typeof _f3, Ren>>(toBe<Blocked<"w", "no such column: a">>())
const _f4 = _f3.apply(`drop table t; create table t (a text);`)
expectType<GetApplyError<typeof _f4, Ren>>(toBe<null>())

// SQLT-86: the broken view blocks the ALTERs of its own table too (a DROP COLUMN that would make it read again);
// ADD COLUMN goes on
const _s = m.apply(`create view v as select * from t union select a from u;`).apply(add)
expectType<GetApplyError<typeof _s, `alter table t drop column b`>>(toBe<Blocked<"v", SetOp<"UNION">, "t">>())
expectType<GetApplyError<typeof _s, `alter table t rename to t2`>>(toBe<Blocked<"v", SetOp<"UNION">, "t">>())
expectType<GetApplyError<typeof _s, `alter table t add column c text`>>(toBe<null>())

// SQLT-86 (3913): a column a view names under a view's or a CTE's column list
const s = sqlMigrations({ driver: sqliteMockDriver }).apply(`create table t (a text, b text);`)
const _n1 = s.apply(`create view v (x) as select a from t;`)
expectType<GetApplyError<typeof _n1, `alter table t drop column a`>>(
	toBe<DbtyperError<3913, "ALTER TABLE t DROP COLUMN a: view v uses a">>(),
)
const _n2 = s.apply(`create view v as with c (x) as (select a from t) select x from c;`)
expectType<GetApplyError<typeof _n2, `alter table t drop column a`>>(
	toBe<DbtyperError<3913, "ALTER TABLE t DROP COLUMN a: view v uses a">>(),
)

// SQLT-86: a recursive CTE's UNION ALL is a set operation too (its anchor's `*` widens, the recursive arm does not);
// and what its arms name counts for 3913
const _r1 = m
	.apply(`create view v as with recursive c as (select * from t union all select a from c) select * from c;`)
	.apply(add)
expectType<GetApplyError<typeof _r1, Ren>>(toBe<Blocked<"v", SetOp<"UNION ALL">>>())
const _r2 = m
	.apply(`create view v as with recursive c as (select * from t union all select * from c) select * from c;`)
	.apply(add)
expectType<GetApplyError<typeof _r2, Ren>>(toBe<null>())
const _r3 = s.apply(`create view v as with recursive c as (select a from t union all select a from c) select * from c;`)
expectType<GetApplyError<typeof _r3, `alter table t drop column a`>>(
	toBe<DbtyperError<3913, "ALTER TABLE t DROP COLUMN a: view v uses a">>(),
)
