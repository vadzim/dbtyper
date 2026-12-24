// SQLT-84, SQLT-86 (#423, by the implementer): the rewrite of an unaliased expression's text resolves its names by
// scope (a subquery's own FROM first), RENAME TO rewrites a subquery FROM that names no column, a column SQLite
// numbers at random is left out, and a dropped table or view breaks the views over it. The real-engine side, with
// the same chains: test/runtime/sqlt-84-view-scope-423.test.ts.
import { sqlMigrations, type GetApplyError, type GetQueryError } from "../../src/core/sql-database.ts"
import type { DbtyperError } from "../../src/dbtyper-error.ts"
import { sqliteMockDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

type T = string | null
type N = number | null
const m = sqlMigrations({ driver: sqliteMockDriver }).apply(
	`create table t (id integer, a text); create table u (a text, n integer);`,
)

// SQLT-84: an IN subquery's `a` is u's, the outer `a` is t's
const _i1 = await m
	.apply(`create view v as select a in (select a from u) from t; alter table u rename column a to z;`)
	.database()
	.query(`select * from v`)
expectType<typeof _i1>(toBe<{ "a in (select z from u)": N }[]>())
const _i2 = await m
	.apply(`create view v as select a in (select a from u) from t; alter table t rename column a to z;`)
	.database()
	.query(`select * from v`)
expectType<typeof _i2>(toBe<{ "z in (select a from u)": N }[]>())
const _i3 = await m
	.apply(
		`create view v as select case when a in (select a from u) then 1 end from t; alter table u rename column a to z;`,
	)
	.database()
	.query(`select * from v`)
expectType<typeof _i3>(toBe<{ "case when a in (select z from u) then 1 end": N }[]>())

// SQLT-84: a correlated subquery: `u.a` is u's, `t.a` the outer t's
const _c1 = await m
	.apply(
		`create view v as select id + (select max(n) from u where u.a = t.a) from t; alter table t rename column a to z;`,
	)
	.database()
	.query(`select * from v`)
expectType<typeof _c1>(toBe<{ "id + (select max(n) from u where u.a = t.z)": N }[]>())
const _c2 = await m
	.apply(
		`create view v as select id + (select max(n) from u where u.a = t.a) from t; alter table u rename column a to z;`,
	)
	.database()
	.query(`select * from v`)
expectType<typeof _c2>(toBe<{ "id + (select max(n) from u where u.z = t.a)": N }[]>())
const _c3 = await m
	.apply(`create view v as select (select a from u where u.a = t.a) from t; alter table t rename column a to z;`)
	.database()
	.query(`select * from v`)
expectType<typeof _c3>(toBe<{ "(select a from u where u.a = t.z)": T }[]>())
const _c4 = await m
	.apply(`create view v as select (select a from u where u.a = t.a) from t; alter table u rename column a to z;`)
	.database()
	.query(`select * from v`)
expectType<typeof _c4>(toBe<{ "(select z from u where u.z = t.a)": T }[]>())

// SQLT-84: an alias inside the subquery hides the outer table of that name
const _a1 = await m
	.apply(`create view v as select (select t.a from u t) from t; alter table u rename column a to z;`)
	.database()
	.query(`select * from v`)
expectType<typeof _a1>(toBe<{ "(select t.z from u t)": T }[]>())
const _a2 = await m
	.apply(`create view v as select (select t.a from u t) from t; alter table t rename column a to z;`)
	.database()
	.query(`select * from v`)
expectType<typeof _a2>(toBe<{ "(select t.a from u t)": T }[]>())

// SQLT-84: an alias after a subquery's table is not a column reference, and a RENAME TO leaves an alias alone
const _a3 = await m
	.apply(
		`create view v as select (select n from u a where a.n > 1 and t.a is not null) from t; alter table t rename column a to z;`,
	)
	.database()
	.query(`select * from v`)
expectType<typeof _a3>(toBe<{ "(select n from u a where a.n > 1 and t.z is not null)": N }[]>())
const _a4 = await m
	.apply(`create view v as select (select n from u as a where a.n > 1) from t; alter table t rename column a to z;`)
	.database()
	.query(`select * from v`)
expectType<typeof _a4>(toBe<{ "(select n from u as a where a.n > 1)": N }[]>())
const _a5 = await m
	.apply(`create view v as select (select count(*) from u t) from t; alter table t rename to t2;`)
	.database()
	.query(`select * from v`)
expectType<typeof _a5>(toBe<{ "(select count(*) from u t)": number }[]>())

// SQLT-84: RENAME TO of a subquery's table that names no column, and of a schema-qualified one
const _t1 = await m
	.apply(`create view v as select (select count(*) from t) from t; alter table t rename to t2;`)
	.database()
	.query(`select * from v`)
expectType<typeof _t1>(toBe<{ '(select count(*) from "t2")': number }[]>())
const _t2 = await m
	.apply(`create view v as select (select a from main.t) from t; alter table t rename to t2;`)
	.database()
	.query(`select * from v`)
expectType<typeof _t2>(toBe<{ '(select a from main."t2")': T }[]>())

// SQLT-84: SQLite names repeats `:1` to `:4`; the sixth column of one name gets a random suffix and is left out
const _d1 = await m
	.apply(`create view v as select a as abc, a as abC, a as aBc, a as aBC, a as Abc, a as AbC from t;`)
	.database()
	.query(`select * from v`)
expectType<typeof _d1>(toBe<{ abc: T; "abC:1": T; "aBc:2": T; "aBC:3": T; "Abc:4": T }[]>())
const _d2 = await m
	.apply(
		`create table w (id2 integer); create table x (id3 integer);
		 create view v as select t.a as abc, t.a as abC, t.a as aBc, t.a as aBC, u.n, w.*, x.* from t, u, w, x;
		 alter table w add column Abc text; alter table x add column ABC text;`,
	)
	.database()
	.query(`select * from v`)
expectType<typeof _d2>(toBe<{ abc: T; "abC:1": T; "aBc:2": T; "aBC:3": T; n: N; id2: N; "Abc:4": T; id3: N }[]>())

// SQLT-86: a dropped table or view breaks the views that read it until it is created again
type Gone<V extends string, R extends string> = `view ${V} can no longer be read: no such table: main.${R}`
const o = m.apply(`create table o (p text);`)
const _g1 = o.apply(`create view v as select (select count(*) from t) from o; drop table t;`)
expectType<GetQueryError<ReturnType<typeof _g1.database>, `select * from v`>>(
	toBe<DbtyperError<3914, "View v can no longer be read: no such table: main.t">>(),
)
expectType<GetApplyError<typeof _g1, `alter table o rename column p to q`>>(
	toBe<DbtyperError<3915, `ALTER TABLE o: ${Gone<"v", "t">}`>>(),
)
const _g2 = await o
	.apply(
		`create view v as select a from t; drop table t; alter table o add column z text; create table t (a integer);`,
	)
	.database()
	.query(`select * from v`)
// SQLT-86 (spec 0ffcb42, #431): the view reads the new table again, so its `a` is the new INTEGER column
expectType<typeof _g2>(toBe<{ a: number | null }[]>())
const _g3 = o.apply(`create view v as select a from t; create view w as select * from v; drop view v;`)
expectType<GetApplyError<typeof _g3, `alter table o rename to o2`>>(
	toBe<DbtyperError<3915, `ALTER TABLE o: ${Gone<"w", "v">}`>>(),
)
const _g4 = await _g3
	.apply(`create view v as select p as a from o; alter table o rename to o2;`)
	.database()
	.query(`select * from w`)
expectType<typeof _g4>(toBe<{ a: T }[]>())
