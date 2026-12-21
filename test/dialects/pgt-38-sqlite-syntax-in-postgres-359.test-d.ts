// #359 Check PGT-38 (verification/postgres.md): SQLite-only syntax in a PostgreSQL chain is dbtyper:1901 naming the construct.
import { sqlMigrations, type GetApplyError, type GetQueryError } from "../../src/core/sql-database.ts"
import type { DbtyperError } from "../../src/dbtyper-error.ts"
import { mockDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

const _pg = sqlMigrations({ driver: mockDriver })
	.apply(`create table users (id text not null, name text not null); create table t2 (tags text[] not null);`)
	.database()
type Err<S extends string> = GetQueryError<typeof _pg, S>
type Mig<S extends string> = GetApplyError<typeof _migrations, S>
type Is1901<E> = E extends DbtyperError<1901, `${string}SQLite-only${string}`> ? true : false
const _migrations = sqlMigrations({ driver: mockDriver })

// Check PGT-38: every construct of the Check line
expectType<Is1901<Err<"insert or ignore into users (name) values ('a')">>>(toBe<true>())
expectType<Is1901<Err<"replace into users (name) values ('a')">>>(toBe<true>())
expectType<Is1901<Err<"pragma table_info(users)">>>(toBe<true>())
expectType<Is1901<Err<"select `name` from users">>>(toBe<true>())
// Check PGT-38: a hint where one exists
expectType<
	Err<"insert or ignore into users (name) values ('a')"> extends DbtyperError<1901, `${string}ON CONFLICT${string}`>
		? true
		: false
>(toBe<true>())

// Check PGT-38: the remaining constructs of the Check line (the chain has `users`, so the construct is reached, not 2200)
expectType<Is1901<Mig<"create virtual table ft using fts5(body)">>>(toBe<true>())
expectType<Is1901<Mig<"create view if not exists v as select 1 as a">>>(toBe<true>())
expectType<Is1901<Err<"select [name] from users">>>(toBe<true>())
expectType<Is1901<GetQueryError<typeof _pg, "select name from users where id = @id", { id: "1" }>>>(toBe<true>())
expectType<Is1901<Err<"select name from users where name glob 'a*'">>>(toBe<true>())
expectType<Is1901<Mig<"create table t (id integer primary key autoincrement)">>>(toBe<true>())
expectType<Is1901<Mig<"create table t (id integer primary key) strict">>>(toBe<true>())
expectType<Is1901<Mig<"create table t (id integer primary key) without rowid">>>(toBe<true>())
expectType<Is1901<Err<"select name from users limit 1, 2">>>(toBe<true>())

// Check PGT-38: `tags[1]` (tags `text[]`) stays valid: a subscript, not a name
const _sub = await _pg.query("select tags[1] as t from t2")
expectType<typeof _sub>(toBe<{ t: string | null }[]>())
