// #359 CHECK FAILS PGT-38 (skipped): these constructs are not dbtyper:1901 "SQLite-only" in a PostgreSQL chain
// (virtual table 1916, view if not exists 3900, [x] / @id 1007, glob 2600, autoincrement 1505, strict / without rowid / limit m, n 1105).
// Also: `select tags[1] as t from t2` (tags `text[]`) stays valid in a PostgreSQL chain,
// but dbtyper answers dbtyper:1106 "Expected FROM after SELECT list, ... an array slice a[1:2]".
import { sqlMigrations, type GetApplyError, type GetQueryError } from "../../src/core/sql-database.ts"
import type { DbtyperError } from "../../src/dbtyper-error.ts"
import { mockDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

const pg = sqlMigrations({ driver: mockDriver }).apply(`create table t2 (tags text[] not null);`).database()
const _sub = await pg.query("select tags[1] as t from t2")
expectType<typeof _sub>(toBe<{ t: string | null }[]>())

const _migrations = sqlMigrations({ driver: mockDriver })
type Err<S extends string> = GetQueryError<typeof pg, S>
type Mig<S extends string> = GetApplyError<typeof _migrations, S>
type Is1901<E> = E extends DbtyperError<1901, `${string}SQLite-only${string}`> ? true : false
expectType<Is1901<Mig<"create virtual table ft using fts5(body)">>>(toBe<true>())
expectType<Is1901<Mig<"create view if not exists v as select 1 as a">>>(toBe<true>())
expectType<Is1901<Err<"select [name] from users">>>(toBe<true>())
expectType<Is1901<GetQueryError<typeof pg, "select name from users where id = @id", { id: "1" }>>>(toBe<true>())
expectType<Is1901<Err<"select name from users where name glob 'a*'">>>(toBe<true>())
expectType<Is1901<Mig<"create table t (id integer primary key autoincrement)">>>(toBe<true>())
expectType<Is1901<Mig<"create table t (id integer primary key) strict">>>(toBe<true>())
expectType<Is1901<Mig<"create table t (id integer primary key) without rowid">>>(toBe<true>())
expectType<Is1901<Err<"select name from users limit 1, 2">>>(toBe<true>())
