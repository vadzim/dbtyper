// SQLT-84 (#430, by the implementer): RENAME TO rewrites a qualifier that names the table, never an alias, also an alias
// spelled like the table. The node:sqlite twin is test/runtime/sqlt-84-view-alias-430.test.ts.
import { sqlMigrations } from "../../src/core/sql-database.ts"
import { sqliteMockDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

const m = sqlMigrations({ driver: sqliteMockDriver }).apply(`create table t (id integer, a text);`)

// SQLT-84: `t` after `as t` is the alias, which SQLite leaves alone
const _as = await m
	.apply(`create view v as select t.a||1 from t as t; alter table t rename to t2;`)
	.database()
	.query(`select * from v`)
expectType<typeof _as>(toBe<{ "t.a||1": string | null }[]>())

// SQLT-84: without AS too
const _bare = await m
	.apply(`create view v as select t.a||1 from t t; alter table t rename to t2;`)
	.database()
	.query(`select * from v`)
expectType<typeof _bare>(toBe<{ "t.a||1": string | null }[]>())

// SQLT-84: without an alias the qualifier is the table's name and is rewritten
const _none = await m
	.apply(`create view v as select t.a||1 from t; alter table t rename to t2;`)
	.database()
	.query(`select * from v`)
expectType<typeof _none>(toBe<{ '"t2".a||1': string | null }[]>())

// SQLT-84: in a subquery of the expression as well
const _sub = await m
	.apply(`create view v as select (select t.a from t as t limit 1)||1 from t; alter table t rename to t2;`)
	.database()
	.query(`select * from v`)
expectType<typeof _sub>(toBe<{ '(select t.a from "t2" as t limit 1)||1': string | null }[]>())
