// PGT-44 (SEL-27): on PostgreSQL the columns of a base table whose whole primary key is grouped count as grouped;
// not for a UNIQUE constraint, a view or a table without a primary key.
import { sqlMigrations, type GetQueryError } from "../../src/core/sql-database.ts"
import type { DbtyperError } from "../../src/dbtyper-error.ts"
import { mockDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

type Code<E> = E extends DbtyperError<infer C, string> ? C : E

// Check PGT-44
const db = sqlMigrations({ driver: mockDriver })
	.apply(
		`create table p (id integer primary key, title text not null, body text);
		create table q (id integer not null unique, title text not null);
		create view pv as select id, title from p;
		create table k2 (a integer, b integer, c text, primary key (a, b));`,
	)
	.database()
const _p = await db.query(`select p.id, p.title, p.body, count(*) as n from p group by p.id`)
expectType<typeof _p>(toBe<{ id: number; title: string; body: string | null; n: string }[]>())
const _x = await db.query(`select x.title from p x group by x.id`)
expectType<typeof _x>(toBe<{ title: string }[]>())
const _k = await db.query(`select c from k2 group by a, b`)
expectType<typeof _k>(toBe<{ c: string | null }[]>())
expectType<Code<GetQueryError<typeof db, `select c from k2 group by a`>>>(toBe<3403>())
expectType<Code<GetQueryError<typeof db, `select title from q group by id`>>>(toBe<3403>())
expectType<Code<GetQueryError<typeof db, `select title from pv group by id`>>>(toBe<3403>())
// the lemmy shape: a LEFT JOIN, grouped by the primary key of the left table
const _j = await sqlMigrations({ driver: mockDriver })
	.apply(
		`create table users (id integer primary key, name text not null);
		create table orders (id integer primary key, user_id integer not null)`,
	)
	.database()
	.query(`select u.id, u.name, count(o.id) as n from users u left join orders o on o.user_id = u.id group by u.id`)
expectType<typeof _j>(toBe<{ id: number; name: string; n: string }[]>())
