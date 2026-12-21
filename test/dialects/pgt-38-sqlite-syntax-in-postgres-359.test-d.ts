// #359 Check PGT-38 (verification/postgres.md): SQLite-only syntax in a PostgreSQL chain is dbtyper:1901 naming the construct.
import { sqlMigrations, type GetQueryError } from "../../src/core/sql-database.ts"
import type { DbtyperError } from "../../src/dbtyper-error.ts"
import { mockDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

const _pg = sqlMigrations({ driver: mockDriver })
	.apply(`create table users (id text not null, name text not null); create table t2 (tags text[] not null);`)
	.database()
type Err<S extends string> = GetQueryError<typeof _pg, S>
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
