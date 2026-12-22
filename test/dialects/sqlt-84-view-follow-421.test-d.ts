// SQLT-84 (#421, by the implementer): a subquery inside an unaliased expression is rewritten by RENAME COLUMN and
// RENAME TO, and a self join whose first item has no alias follows its columns. The real-engine side, with the same
// chains: test/runtime/sqlt-84-view-follow-421.test.ts.
import { sqlMigrations } from "../../src/core/sql-database.ts"
import { sqliteMockDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

type T = string | null
const m = sqlMigrations({ driver: sqliteMockDriver }).apply(`create table t (id integer, a text, b text);`)
const views = `create view v as select (select a from t) from t;
	create view v2 as select upper((select t.a from t limit 1)) from t;
	create view v3 as select exists (select 1 from t where a = 'x') from t;`

// SQLT-84: RENAME COLUMN rewrites the names inside the subquery
const _c = m.apply(views).apply(`alter table t rename column a to z;`).database()
const _c1 = await _c.query(`select * from v`)
expectType<typeof _c1>(toBe<{ "(select z from t)": T }[]>())
const _c2 = await _c.query(`select * from v2`)
expectType<typeof _c2>(toBe<{ "upper((select t.z from t limit 1))": T }[]>())
const _c3 = await _c.query(`select * from v3`)
expectType<typeof _c3>(toBe<{ "exists (select 1 from t where z = 'x')": number }[]>())

// SQLT-84: RENAME TO rewrites the subquery's FROM and qualifiers
const _r = m.apply(views).apply(`alter table t rename to t2;`).database()
const _r1 = await _r.query(`select * from v`)
expectType<typeof _r1>(toBe<{ '(select a from "t2")': T }[]>())
const _r2 = await _r.query(`select * from v2`)
expectType<typeof _r2>(toBe<{ 'upper((select "t2".a from "t2" limit 1))': T }[]>())
const _r3 = await _r.query(`select * from v3`)
expectType<typeof _r3>(toBe<{ "exists (select 1 from \"t2\" where a = 'x')": number }[]>())

// SQLT-84: `from t join t x`: `x.a` follows the RENAME, `x.*` the ADD (`x.id` is not null: the ON equality)
const _j = m
	.apply(
		`create view v as select x.a, t.b from t join t x on x.id = t.id;
		 create view w as select x.* from t join t x on x.id = t.id;`,
	)
	.apply(`alter table t rename column a to z; alter table t add column c text;`)
	.database()
const _j1 = await _j.query(`select * from v`)
expectType<typeof _j1>(toBe<{ z: T; b: T }[]>())
const _j2 = await _j.query(`select * from w`)
expectType<typeof _j2>(toBe<{ id: number; z: T; b: T; c: T }[]>())
