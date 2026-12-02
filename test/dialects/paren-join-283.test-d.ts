// #283: a parenthesized joined table `FROM (a JOIN b ON …)` is read like the unparenthesized join, as PostgreSQL
// (`joined_table: '(' joined_table ')'`) and SQLite (`table-or-subquery: ( join-clause )`) run it. pg_dump writes
// every view with a join this way.
import { sqlMigrations, type GetQueryError } from "../../src/core/sql-database.ts"
import type { DbtyperError } from "../../src/dbtyper-error.ts"
import { mockDriver, sqliteMockDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

type Code<E> = E extends DbtyperError<infer C, string> ? C : E

const db = sqlMigrations({ driver: mockDriver })
	.apply(
		`create table t (id integer primary key);
		 create table u (id integer primary key, t_id integer not null, b text);
		 create table w (id integer primary key, u_id integer not null, c text not null);
		 create view v as select t.id, u.b from (t join u on u.t_id = t.id);
		 create view v2 as select t.id, u.b, w.c from ((t join u on (u.t_id = t.id)) left join w on (w.u_id = u.id));`,
	)
	.database()

const _view = await db.query(`select id, b from v`)
expectType<typeof _view>(toBe<{ id: number; b: string | null }[]>())
const _view2 = await db.query(`select id, b, c from v2`)
expectType<typeof _view2>(toBe<{ id: number; b: string | null; c: string | null }[]>())

const _sel = await db.query(`select t.id, u.b from (t join u on u.t_id = t.id)`)
expectType<typeof _sel>(toBe<{ id: number; b: string | null }[]>())

// a join after the group, and a group on the right of an outer join (both of its tables become nullable)
const _after = await db.query(`select x.id, w.c from (t as x join u on u.t_id = x.id) join w on w.u_id = u.id`)
expectType<typeof _after>(toBe<{ id: number; c: string }[]>())
const _right = await db.query(
	`select w.c, u.id as uid, t.id as tid from w left join (u join t on t.id = u.t_id) on u.id = w.u_id`,
)
expectType<typeof _right>(toBe<{ c: string; uid: number | null; tid: number | null }[]>())

// a RIGHT join inside the group makes only the group's left side nullable, not the items before the group
const _inner = await db.query(`select w.c, u.id as uid from w join (u right join t on t.id = u.t_id) on true`)
expectType<typeof _inner>(toBe<{ c: string; uid: number | null }[]>())

// an unknown table inside the group is still an error; a query that is no SELECT is still 1102
expectType<Code<GetQueryError<typeof db, `select 1 from (t join nope on true)`>>>(toBe<2200>())
expectType<Code<GetQueryError<typeof db, `select 1 from (delete from t returning id)`>>>(toBe<1102>())

const lite = sqlMigrations({ driver: sqliteMockDriver })
	.apply(
		`create table t (id integer primary key);
		 create table u (id integer primary key, t_id integer not null, b text);`,
	)
	.database()
const _lite = await lite.query(`select t.id, u.b from (t join u on u.t_id = t.id)`)
expectType<typeof _lite>(toBe<{ id: number; b: string | null }[]>())
