// Check SQLT-84 (type side): a SQLite view follows a later RENAME COLUMN and ADD COLUMN of the table it reads; a
// PostgreSQL view keeps the names and columns it had at CREATE VIEW. The real-engine side:
// test/runtime/sqlt-84-view-follows-table.test.ts.
import { sqlMigrations } from "../../src/core/sql-database.ts"
import { mockDriver, sqliteMockDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

const lite = sqlMigrations({ driver: sqliteMockDriver })
	.apply(
		`create table users (id integer primary key, name text not null);
		 create view v as select id, name from users;
		 create view w as select * from users;`,
	)
	.apply(`alter table users rename column name to nm;`)
	.apply(`alter table users add column age integer;`)
	.database()

// the renamed column shows under its new name in `v`
const _v = await lite.query(`select * from v`)
expectType<typeof _v>(toBe<{ id: number; nm: string }[]>())
// the `*` view gains the added column, and follows the rename too
const _w = await lite.query(`select * from w`)
expectType<typeof _w>(toBe<{ id: number; nm: string; age: number | null }[]>())

// the Check's own order: rename only, then the `*` view with a later ADD COLUMN
const chain = sqlMigrations({ driver: sqliteMockDriver })
	.apply(
		`create table users (id integer primary key, name text not null);
		 create view v as select id, name from users;
		 alter table users rename column name to nm;`,
	)
	.apply(`create view w as select * from users`)
	.apply(`alter table users add column age integer`)
	.database()
const _cv = await chain.query(`select * from v`)
expectType<typeof _cv>(toBe<{ id: number; nm: string }[]>())
const _cw = await chain.query(`select * from w`)
expectType<typeof _cw>(toBe<{ id: number; nm: string; age: number | null }[]>())

// PostgreSQL keeps what CREATE VIEW gave
const pg = sqlMigrations({ driver: mockDriver })
	.apply(
		`create table users (id integer primary key, name text not null);
		 create view v as select id, name from users;
		 create view w as select * from users;`,
	)
	.apply(`alter table users rename column name to nm;`)
	.apply(`alter table users add column age integer;`)
	.database()
const _pv = await pg.query(`select * from v`)
expectType<typeof _pv>(toBe<{ id: number; name: string }[]>())
const _pw = await pg.query(`select * from w`)
expectType<typeof _pw>(toBe<{ id: number; name: string }[]>())

// DROP COLUMN: a `*` view loses the dropped column
const dropped = sqlMigrations({ driver: sqliteMockDriver })
	.apply(
		`create table users (id integer primary key, name text not null, age integer); create view w as select * from users;`,
	)
	.apply(`alter table users drop column age`)
	.database()
const _dw = await dropped.query(`select * from w`)
expectType<typeof _dw>(toBe<{ id: number; name: string }[]>())
