// SCHEMA-17, SCHEMA-21, PGT-19 (#315): a view is re-evaluated against its tables as they are now, so after
// `ALTER TABLE … ALTER COLUMN … DROP NOT NULL` the view columns that read the column are nullable too
// (SPEC-Q SCHEMA-17, A: per output column, by the base columns it reads; a read that is not tracked widens on any DROP NOT NULL).
import { sqlMigrations } from "../../src/core/sql-database.ts"
import { mockDriver, sqliteMockDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

const ddl = `create table a (id integer primary key, name text not null, code text not null);
	create table b (id integer primary key, title text not null);
	create view v as select id, name from a;
	create view vs as select * from a;
	create view vl (k, n) as select id, name from a;
	create view ve as select id, upper(name) as up, array[name] as names, count(name) as c from a group by id, name;
	create view vv as select id, name as nm from v;
	create view vc as select id, code from a;
	create view vb as select id, title from b;`

// SCHEMA-17, PostgreSQL: the repro of #315 and its neighbours
const pg = sqlMigrations({ driver: mockDriver })
	.apply(ddl)
	.apply(`alter table a alter column name drop not null;`)
	.database()
const _v = await pg.query(`select id, name from v`)
expectType<typeof _v>(toBe<Array<{ id: number; name: string | null }>>())
const _vs = await pg.query(`select id, name, code from vs`)
expectType<typeof _vs>(toBe<Array<{ id: number; name: string | null; code: string }>>())
const _vl = await pg.query(`select k, n from vl`)
expectType<typeof _vl>(toBe<Array<{ k: number; n: string | null }>>())
const _ve = await pg.query(`select id, up, names, c from ve`)
// the array widens as a whole (its elements included); count(…) is never NULL (bigint: string)
expectType<typeof _ve>(
	toBe<Array<{ id: number; up: string | null; names: readonly (string | null)[] | null; c: string }>>(),
)
const _vv = await pg.query(`select id, nm from vv`)
expectType<typeof _vv>(toBe<Array<{ id: number; nm: string | null }>>())
const _vc = await pg.query(`select id, code from vc`)
expectType<typeof _vc>(toBe<Array<{ id: number; code: string }>>())
const _vb = await pg.query(`select id, title from vb`)
expectType<typeof _vb>(toBe<Array<{ id: number; title: string }>>())

// SCHEMA-17, SQLite (3.53+ has ALTER COLUMN … DROP NOT NULL)
const lite = sqlMigrations({ driver: sqliteMockDriver })
	.apply(
		`create table a (id integer primary key, name text not null);
		 create view v as select id, name from a;`,
	)
	.apply(`alter table a alter column name drop not null;`)
	.database()
const _lv = await lite.query(`select id, name from v`)
expectType<typeof _lv>(toBe<Array<{ id: number; name: string | null }>>())

// SCHEMA-17 after SCHEMA-21 / PGT-19 renames: the view follows the renamed column and table
const renamed = sqlMigrations({ driver: mockDriver })
	.apply(ddl)
	.apply(`alter table a rename column name to full_name;`)
	.apply(`alter table a rename to people;`)
	.apply(`alter table people alter column full_name drop not null;`)
	.database()
const _rv = await renamed.query(`select id, name from v`)
expectType<typeof _rv>(toBe<Array<{ id: number; name: string | null }>>())
const _rc = await renamed.query(`select id, code from vc`)
expectType<typeof _rc>(toBe<Array<{ id: number; code: string }>>())

// SCHEMA-17: reads that are not tracked column by column (a CTE, a set operation) widen the view on any DROP NOT NULL
const untracked = sqlMigrations({ driver: mockDriver })
	.apply(
		`create table a (id integer primary key, name text not null);
		 create table b (id integer primary key, title text not null);
		 create view vw as with x as (select id, name from a) select id, name from x;
		 create view vu as select id, title from b union all select id, name from a;
		 create view vq as select id, (select max(title) from b) as t, exists (select 1 from b) as e from a;`,
	)
	.apply(`alter table a alter column name drop not null;`)
	.database()
const _uw = await untracked.query(`select name from vw`)
expectType<typeof _uw>(toBe<Array<{ name: string | null }>>())
const _uu = await untracked.query(`select title from vu`)
expectType<typeof _uu>(toBe<Array<{ title: string | null }>>())
const _uq = await untracked.query(`select id, e from vq`)
expectType<typeof _uq>(toBe<Array<{ id: number; e: boolean }>>())

// SCHEMA-17: the right arm of a set operation, and a scalar subquery's own read
const rightArm = sqlMigrations({ driver: mockDriver })
	.apply(
		`create table a (id integer primary key, name text not null);
		 create table b (id integer primary key, title text not null);
		 create view vu as select id, name from a union all select id, title from b;
		 create view vq as select id, coalesce((select title from b limit 1), name) as c from a;`,
	)
	.apply(`alter table b alter column title drop not null;`)
	.database()
const _ru = await rightArm.query(`select name from vu`)
expectType<typeof _ru>(toBe<Array<{ name: string | null }>>())
const _rq = await rightArm.query(`select id, c from vq`)
expectType<typeof _rq>(toBe<Array<{ id: number; c: string | null }>>())

// SCHEMA-17: a view over a view that is replaced (PostgreSQL CREATE OR REPLACE) or dropped and created again (SQLite)
// reads the new one, so its columns are as wide as the new view may be
const replaced = sqlMigrations({ driver: mockDriver })
	.apply(
		`create table a (id integer primary key, name text not null);
		 create table b (id integer primary key, title text not null);
		 create view v1 as select name from a;
		 create view v2 as select name from v1;
		 create or replace view v1 as select title as name from b;`,
	)
	.apply(`alter table b alter column title drop not null;`)
	.database()
const _rv2 = await replaced.query(`select name from v2`)
expectType<typeof _rv2>(toBe<Array<{ name: string | null }>>())
const recreated = sqlMigrations({ driver: sqliteMockDriver })
	.apply(
		`create table a (id integer primary key, name text not null);
		 create table b (id integer primary key, title text);
		 create view v1 as select name from a;
		 create view v2 as select name from v1;
		 drop view v1;
		 create view v1 as select title as name from b;`,
	)
	.database()
const _cv2 = await recreated.query(`select name from v2`)
expectType<typeof _cv2>(toBe<Array<{ name: string | null }>>())

// SCHEMA-17: SET NOT NULL narrows the table only (the view stays as wide as it was)
const narrowed = sqlMigrations({ driver: mockDriver })
	.apply(
		`create table a (id integer primary key, name text);
		 create view v as select id, name from a;`,
	)
	.apply(`alter table a alter column name set not null;`)
	.database()
const _nv = await narrowed.query(`select name from v`)
expectType<typeof _nv>(toBe<Array<{ name: string | null }>>())
