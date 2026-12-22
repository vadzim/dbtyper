// SQLT-86, SQLT-84 (#431, #433, #434, by the implementer): a `*` over a view dropped and created again expands again;
// with several sources missing, 3914 names the first in SQLite's order; RENAME COLUMN of a USING column at any depth is
// 3916; the #434 review cases. The node:sqlite twin is test/runtime/sqlt-86-view-sources-431.test.ts.
import { sqlMigrations, type GetApplyError, type GetQueryError } from "../../src/core/sql-database.ts"
import type { DbtyperError } from "../../src/dbtyper-error.ts"
import { sqliteMockDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

const m = sqlMigrations({ driver: sqliteMockDriver })

// SQLT-86 (#431): a `*` over a view expands again once the view is created again, also through a view over it
const _again = await m
	.apply(
		`create table t (a text, b text); create view v0 as select a from t; create view v as select * from v0; drop view v0; create view v0 as select a, b from t;`,
	)
	.database()
	.query(`select * from v`)
expectType<typeof _again>(toBe<{ a: string | null; b: string | null }[]>())
const _chain = await m
	.apply(
		`create table t (a text, b text); create view v0 as select a from t; create view w as select * from v0; create view v as select * from w; drop view v0; create view v0 as select a, b from t;`,
	)
	.database()
	.query(`select * from v`)
expectType<typeof _chain>(toBe<{ a: string | null; b: string | null }[]>())
// SQLT-86, SQLT-84: as a table, and the expanded columns follow a later RENAME COLUMN and ADD COLUMN under the view
const _table = await m
	.apply(
		`create table t (a text); create view v0 as select a from t; create view v as select * from v0; drop view v0; create table v0 (x integer, y text);`,
	)
	.database()
	.query(`select * from v`)
expectType<typeof _table>(toBe<{ x: number | null; y: string | null }[]>())
const _follows = await m
	.apply(
		`create table t (a text, b text); create view v0 as select a from t; create view v as select * from v0; drop view v0; create view v0 as select a, b from t; alter table t rename column b to c; alter table t add column d text;`,
	)
	.database()
	.query(`select * from v`)
expectType<typeof _follows>(toBe<{ a: string | null; c: string | null }[]>())
// SQLT-86: a column read again takes the new source's type, nullable on the optional side of an outer join
const _outer = await m
	.apply(
		`create table t (id integer not null); create table u (id integer not null, b text not null); create view v as select t.id, u.b from t left join u on u.id = t.id; drop table u; create table u (id integer not null, b integer not null);`,
	)
	.database()
	.query(`select * from v`)
expectType<typeof _outer>(toBe<{ id: number; b: number | null }[]>())
const _outerStar = await m
	.apply(
		`create table t (id integer not null); create table u (id integer not null, b text not null); create view u0 as select * from u; create view v as select t.id as tid, u0.* from t left join u0 on u0.id = t.id; drop view u0; create view u0 as select b, id from u;`,
	)
	.database()
	.query(`select * from v`)
expectType<typeof _outerStar>(toBe<{ tid: number; b: string | null; id: number | null }[]>())

// SQLT-86 (#431): 3914 names the first missing source SQLite resolves
type Gone<T extends string> = DbtyperError<3914, `View v can no longer be read: no such table: main.${T}`>
const _s = m.apply(
	`create table t (a text); create table u (b text); create table w (c text); create table x (d text);`,
)
type Read<V extends string> = GetQueryError<ReturnType<ReturnType<typeof _s.apply<V>>["database"]>, `select * from v`>
// FROM items left to right, a derived table, a view and a CTE in place
expectType<Read<`create view v as select a, b from t, u; drop table u; drop table t;`>>(toBe<Gone<"t">>())
expectType<Read<`create view v as select b, a from (select b from u), t; drop table t; drop table u;`>>(
	toBe<Gone<"u">>(),
)
expectType<
	Read<`create view y as select b from u; create view v as select a, b from y, t; drop table t; drop view y;`>
>(toBe<Gone<"y">>())
expectType<Read<`create view v as with c as (select b from u) select a, b from c, t; drop table t; drop table u;`>>(
	toBe<Gone<"u">>(),
)
expectType<Read<`create view v as with c as (select b from u) select a, b from t, c; drop table u; drop table t;`>>(
	toBe<Gone<"t">>(),
)
// a derived table's own FROM before its expressions' subqueries
expectType<
	Read<`create view v as select a from (select (select b from u) from w), t; drop table t; drop table u; drop table w;`>
>(toBe<Gone<"w">>())
// then the subqueries of the select list, WHERE, GROUP BY, HAVING, ORDER BY, LIMIT; then JOIN … ON
expectType<
	Read<`create view v as select (select b from u) as q from t where a in (select c from w); drop table u; drop table w;`>
>(toBe<Gone<"u">>())
expectType<
	Read<`create view v as select 1 as k from t group by a having (select d from x) is null order by (select b from u); drop table u; drop table x;`>
>(toBe<Gone<"x">>())
expectType<
	Read<`create view v as select 1 as k from t join w on (select b from u) is null where a in (select d from x); drop table u; drop table x;`>
>(toBe<Gone<"x">>())
expectType<
	Read<`create view v as select (select b from u where b in (select c from w)) as q, (select d from x) as r from t; drop table w; drop table x;`>
>(toBe<Gone<"w">>())
expectType<
	Read<`create view v as with c as (select b from u) select (select b from c) as q, (select c from w) as r from t; drop table w; drop table u;`>
>(toBe<Gone<"u">>())
// a set operation from its last arm to its first, its ORDER BY with the last arm
expectType<
	Read<`create view v as select a from t union select b from u union select c from w; drop table t; drop table u; drop table w;`>
>(toBe<Gone<"w">>())
expectType<Read<`create view v as select a from t union select (select b from u) from w; drop table u; drop table t;`>>(
	toBe<Gone<"u">>(),
)
expectType<
	Read<`create view v as select a from t union select c from w order by (select b from u); drop table u; drop table t;`>
>(toBe<Gone<"u">>())
// a renamed source keeps its place
expectType<Read<`create view v as select a, b from t, u; alter table t rename to t2; drop table u; drop table t2;`>>(
	toBe<DbtyperError<3914, "View v can no longer be read: no such table: main.t2">>(),
)

// SQLT-86 (#433): RENAME COLUMN of a USING column is 3916 on either side, through a derived table, in a subquery or CTE
const _j = m.apply(`create table t (a text, x text); create table u (a text, y text);`)
type Using<T extends string, V extends string = "v"> = DbtyperError<
	3916,
	`ALTER TABLE ${T} RENAME COLUMN a: view ${V} joins USING (a), which needs a in both tables`
>
expectType<
	GetApplyError<typeof _j, `create view v as select x from t join u using (a); alter table u rename column a to z`>
>(toBe<Using<"u">>())
expectType<
	GetApplyError<
		typeof _j,
		`create view v as select (select x from t join u using (a)) as q from t; alter table t rename column a to z`
	>
>(toBe<Using<"t">>())
expectType<
	GetApplyError<
		typeof _j,
		`create view v as with c as (select x from t join u using (a)) select * from c; alter table t rename column a to z`
	>
>(toBe<Using<"t">>())
expectType<
	GetApplyError<
		typeof _j,
		`create view v as select x from t join u using (a); alter table t rename to t2; alter table t2 rename column a to z`
	>
>(toBe<Using<"t2">>())
// SQLite checks the join first: a view that also reads the column through a subquery gives 3916
expectType<
	GetApplyError<
		typeof _j,
		`create view v as select x from t join u using (a) where x in (select a from (select a from t)); alter table t rename column a to z`
	>
>(toBe<Using<"t">>())
// the first view in creation order decides which of 3912 and 3916
expectType<
	GetApplyError<
		typeof _j,
		`create view v1 as select a from (select a from t); create view v2 as select x from t join u using (a); alter table t rename column a to z`
	>
>(toBe<DbtyperError<3912, "ALTER TABLE t RENAME COLUMN a: view v1 reads a through a view, CTE or subquery">>())
expectType<
	GetApplyError<
		typeof _j,
		`create view v2 as select x from t join u using (a); create view v1 as select a from (select a from t); alter table t rename column a to z`
	>
>(toBe<Using<"t", "v2">>())

// SQLT-84 (#434 1): a subquery in a subquery's LIMIT / OFFSET is rewritten by RENAME COLUMN and RENAME TO
const n = m.apply(`create table t (a text, n integer);`)
const _limit = await n
	.apply(
		`create view v as select (select a from t limit (select n from t)) from t; alter table t rename column n to m;`,
	)
	.database()
	.query(`select * from v`)
expectType<typeof _limit>(toBe<{ "(select a from t limit (select m from t))": string | null }[]>())
const _offset = await n
	.apply(
		`create view v as select (select a from t limit (select n from t limit 1 offset (select n from t))) from t; alter table t rename to t2;`,
	)
	.database()
	.query(`select * from v`)
expectType<typeof _offset>(
	toBe<{ '(select a from "t2" limit (select n from "t2" limit 1 offset (select n from "t2")))': string | null }[]>(),
)

// SQLT-86 (#434 2): RENAME COLUMN through a derived table or CTE inside an expression subquery is 3912, as SQLite
// rejects it; where the inner select renames the column (an alias, a column list) SQLite rewrites it and accepts
const _r = m.apply(`create table t (a text);`)
type Through = DbtyperError<3912, "ALTER TABLE t RENAME COLUMN a: view v reads a through a view, CTE or subquery">
expectType<
	GetApplyError<
		typeof _r,
		`create view v as select (select a from (select a from t)) as q from t; alter table t rename column a to z`
	>
>(toBe<Through>())
expectType<
	GetApplyError<
		typeof _r,
		`create view v as select (with c as (select a from t) select a from c) as q from t; alter table t rename column a to z`
	>
>(toBe<Through>())
expectType<
	GetApplyError<
		typeof _r,
		`create view v as select 1 as k from t where exists (select a from (select a from t)); alter table t rename column a to z`
	>
>(toBe<Through>())
expectType<
	GetApplyError<
		typeof _r,
		`create view v as select (select q from (select a as q from t)) as q from t; alter table t rename column a to z`
	>
>(toBe<null>())
expectType<
	GetApplyError<
		typeof _r,
		`create view v as select (with c (a) as (select a from t) select a from c) as q from t; alter table t rename column a to z`
	>
>(toBe<null>())
