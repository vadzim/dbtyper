// SQLT-84 (#426, by the implementer): RENAME COLUMN and RENAME TO rewrite an unaliased expression's text at the names
// the parser resolved (not by reading the text again): a subquery's later set-operation arms, an alias after `as`, a
// subquery that starts with WITH, a correlated name next to a subquery that names the same column, and a long text.
// The real-engine side, with the same chains: test/runtime/sqlt-84-view-text-ast-426.test.ts.
import { sqlMigrations } from "../../src/core/sql-database.ts"
import { sqliteMockDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

type T = string | null
const m = sqlMigrations({ driver: sqliteMockDriver }).apply(
	`create table t (id integer, a text); create table u (a text, n integer); create table w (a text);`,
)

// SQLT-84: each arm of a subquery's UNION resolves against its own FROM
const _u1 = await m
	.apply(
		`create view v as select (select a from u union select a from w) from t; alter table w rename column a to z;`,
	)
	.database()
	.query(`select * from v`)
expectType<typeof _u1>(toBe<{ "(select a from u union select z from w)": T }[]>())
const _u2 = await m
	.apply(
		`create view v as select (select a from u union select a from w) from t; alter table u rename column a to z;`,
	)
	.database()
	.query(`select * from v`)
expectType<typeof _u2>(toBe<{ "(select z from u union select a from w)": T }[]>())

// SQLT-84: an output alias inside the text is not a column reference
const _s1 = await m
	.apply(
		`create table x (b text, n integer);
		 create view v as select a || (select max(n) as a from x) from t; alter table t rename column a to z;`,
	)
	.database()
	.query(`select * from v`)
expectType<typeof _s1>(toBe<{ "z || (select max(n) as a from x)": T }[]>())
const _s2 = await m
	.apply(`create view v as select (select a as a from u) from t; alter table u rename column a to z;`)
	.database()
	.query(`select * from v`)
expectType<typeof _s2>(toBe<{ "(select z as a from u)": T }[]>())

// SQLT-84: a subquery that starts with WITH is a subquery: its names are its own
const _w1 = await m
	.apply(
		`create view v as select a || (with c as (select a from u) select a from c) from t; alter table t rename column a to z;`,
	)
	.database()
	.query(`select * from v`)
expectType<typeof _w1>(toBe<{ "z || (with c as (select a from u) select a from c)": T }[]>())

// SQLT-84: a correlated name is the outer table's even when another subquery reads a column of that name
const _k1 = await m
	.apply(
		`create table x (b text, n integer);
		 create view v as select (select count(*) from x where b = a) + (select count(a) from w) from t;
		 alter table t rename column a to z;`,
	)
	.database()
	.query(`select * from v`)
expectType<typeof _k1>(toBe<{ "(select count(*) from x where b = z) + (select count(a) from w)": number }[]>())

// SQLT-84: a long unaliased expression is rewritten without TS2589
const sp = " ".repeat(1100) as Spaces1100
const _l1 = await m
	.apply(`create view v as select a ||${sp}id from t; alter table t rename column a to z;` as const)
	.database()
	.query(`select * from v`)
expectType<typeof _l1>(toBe<{ [K in `z ||${Spaces1100}id`]: T }[]>())

// SQLT-84: RENAME TO of a correlated qualifier and of an aliased subquery table
const _r1 = await m
	.apply(`create view v as select (select count(*) from u where u.a = t.a) from t; alter table t rename to t2;`)
	.database()
	.query(`select * from v`)
expectType<typeof _r1>(toBe<{ '(select count(*) from u where u.a = "t2".a)': number }[]>())
const _r2 = await m
	.apply(`create view v as select (select count(*) from u x where x.a = a) from t; alter table u rename to u2;`)
	.database()
	.query(`select * from v`)
expectType<typeof _r2>(toBe<{ '(select count(*) from "u2" x where x.a = a)': number }[]>())

// SQLT-84: the names keep their tables over several renames in a row
const _n1 = await m
	.apply(
		`create view v as select a || (select a from u) from t;
		 alter table t rename column a to z; alter table u rename column a to y; alter table u rename to u2;`,
	)
	.database()
	.query(`select * from v`)
expectType<typeof _n1>(toBe<{ 'z || (select y from "u2")': T }[]>())

type S10 = "          "
type S100 = `${S10}${S10}${S10}${S10}${S10}${S10}${S10}${S10}${S10}${S10}`
type Spaces1100 = `${S100}${S100}${S100}${S100}${S100}${S100}${S100}${S100}${S100}${S100}${S100}`
