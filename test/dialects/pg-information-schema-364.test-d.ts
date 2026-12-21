// Regression for #364: PostgreSQL's built-in information_schema views (tables, columns, schemata) are static,
// schema-qualified, read-only types; the schema cannot be changed.
import { sqlMigrations, type GetApplyError, type GetQueryError } from "../../src/core/sql-database.ts"
import type { DbtyperError } from "../../src/dbtyper-error.ts"
import { mockDriver, sqliteDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

type Code<E> = E extends DbtyperError<infer C, string> ? C : E

const m = sqlMigrations({ driver: mockDriver }).apply(`create table users (id int not null, name text)`)
const db = m.database()

const _exists = await db.query(
	`select exists (select 1 from information_schema.tables where table_schema = $1 and table_name = $2) as ok`,
	["public", "users"],
)
expectType<typeof _exists>(toBe<{ ok: boolean }[]>())

const _cols = await db.query(
	`select c.column_name, c.ordinal_position, c.is_nullable, c.character_maximum_length
	 from information_schema.columns c where c.table_name = 'ghost' order by c.ordinal_position`,
)
expectType<typeof _cols>(
	toBe<
		{
			column_name: string
			ordinal_position: number
			is_nullable: string
			character_maximum_length: number | null
		}[]
	>(),
)

const _schemata = await db.query(`select * from information_schema.schemata`)
expectType<typeof _schemata>(
	toBe<
		{
			catalog_name: string
			schema_name: string
			schema_owner: string
			default_character_set_catalog: string | null
			default_character_set_schema: string | null
			default_character_set_name: string | null
			sql_path: string | null
		}[]
	>(),
)

// joined with a user table
const _join = await db.query(
	`select u.id, t.table_type from users u join information_schema.tables t on t.table_name = u.name`,
)
expectType<typeof _join>(toBe<{ id: number; table_type: string }[]>())

// read by DELETE USING
expectType<
	GetQueryError<typeof db, `delete from users using information_schema.tables t where t.table_name = users.name`>
>(toBe<null>())

// static: the same with no migrations
const _empty = await sqlMigrations({ driver: mockDriver })
	.database()
	.query(`select table_name, commit_action from information_schema.tables`)
expectType<typeof _empty>(toBe<{ table_name: string; commit_action: string | null }[]>())

// not on the search path; untyped views; unknown columns
expectType<Code<GetQueryError<typeof db, `select * from tables`>>>(toBe<2200>())
expectType<GetQueryError<typeof db, `select * from information_schema.views`>>(
	toBe<DbtyperError<2200, "Unknown table information_schema.views in FROM">>(),
)
expectType<Code<GetQueryError<typeof db, `select nope from information_schema.tables`>>>(toBe<2300>())

// read-only: DML and DDL in the schema
type ReadOnly = DbtyperError<3649, "information_schema is built in and read-only">
expectType<GetQueryError<typeof db, `delete from information_schema.tables`>>(toBe<ReadOnly>())
expectType<GetQueryError<typeof db, `insert into information_schema.tables (table_name) values ('x')`>>(
	toBe<ReadOnly>(),
)
expectType<GetQueryError<typeof db, `update information_schema.columns set column_name = 'x'`>>(toBe<ReadOnly>())
expectType<GetApplyError<typeof m, `create table information_schema.t (id int);`>>(toBe<ReadOnly>())
expectType<GetApplyError<typeof m, `create view information_schema.v as select 1 as a;`>>(toBe<ReadOnly>())
expectType<GetApplyError<typeof m, `create type information_schema.e as enum ('a');`>>(toBe<ReadOnly>())
expectType<GetApplyError<typeof m, `create domain information_schema.d as text;`>>(toBe<ReadOnly>())
expectType<GetApplyError<typeof m, `create function information_schema.f() returns int language sql as 'select 1';`>>(
	toBe<ReadOnly>(),
)
expectType<GetApplyError<typeof m, `drop function information_schema.f;`>>(toBe<ReadOnly>())
expectType<GetApplyError<typeof m, `alter table information_schema.tables add column x int;`>>(toBe<ReadOnly>())
expectType<GetApplyError<typeof m, `drop table if exists information_schema.tables;`>>(toBe<ReadOnly>())
expectType<GetApplyError<typeof m, `drop view information_schema.columns;`>>(toBe<ReadOnly>())
expectType<GetApplyError<typeof m, `drop schema information_schema;`>>(toBe<ReadOnly>())
expectType<GetApplyError<typeof m, `drop schema if exists information_schema cascade;`>>(toBe<ReadOnly>())
expectType<Code<GetApplyError<typeof m, `create schema information_schema;`>>>(toBe<3200>())
expectType<GetApplyError<typeof m, `create schema if not exists information_schema;`>>(toBe<null>())

// SQLite has no information_schema
const _lite = sqlMigrations({ driver: sqliteDriver }).database()
expectType<Code<GetQueryError<typeof _lite, `select name from information_schema.tables`>>>(toBe<2207>())
