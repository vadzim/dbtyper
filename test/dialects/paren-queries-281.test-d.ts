// #281 (DML-21, EXPR-17, SEL-9): a parenthesized query after the INSERT target (no column list), and `WITH` inside
// any parenthesized query (a view, a scalar subquery, IN, EXISTS), as PostgreSQL and SQLite run them.
import { sqlMigrations, type GetQueryError } from "../../src/core/sql-database.ts"
import type { DbtyperError } from "../../src/dbtyper-error.ts"
import { mockDriver, sqliteMockDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

type Code<E> = E extends DbtyperError<infer C, string> ? C : E

const db = sqlMigrations({ driver: mockDriver })
	.apply(
		`create type mood as enum ('ok', 'sad');
		 create table t (id int primary key, name text not null, m mood);
		 insert into t (select 1, 'a', 'ok');
		 insert into t (with s as (select 2 as id) select id, 'b', 'sad'::mood from s);
		 create view v as (with s as (select id, name from t) select name from s);`,
	)
	.database()
const _view = await db.query(`select name from v`)
expectType<typeof _view>(toBe<{ name: string }[]>())

// EXPR-17: WITH inside a scalar subquery, IN and EXISTS
const _sub = await db.query(
	`select (with x as (select 1 as a) select a from x) as s,
	        id in (with x as (select id from t) select id from x) as i,
	        exists (with x as (select 1 as a) select a from x) as e from t`,
)
expectType<typeof _sub>(toBe<{ s: number | null; i: boolean; e: boolean }[]>())

// DML-21: the parenthesized query is checked like one without parentheses (column count; enum label, #243)
expectType<Code<GetQueryError<typeof db, `insert into t (select 1, 'a')`>>>(toBe<3500>())
expectType<Code<GetQueryError<typeof db, `insert into t (select 4, 'd', 'nope')`>>>(toBe<2511>())

const _lite = sqlMigrations({ driver: sqliteMockDriver })
	.apply(
		`create table t (id integer primary key, name text not null);
		 insert into t (select 1, 'a');
		 insert into t (with s as (select 2 as id) select id, 'b' from s);`,
	)
	.database()
const _liteRows = await _lite.query(`select (with x as (select 1 as a) select a from x) as s from t`)
expectType<typeof _liteRows>(toBe<{ s: number | null }[]>())
