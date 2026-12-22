// #359 Checks SCHEMA-8, SCHEMA-14, SCHEMA-31 (verification/schema.md), PostgreSQL chain (SQLite part of SCHEMA-31 too).
import { sqlMigrations, type GetApplyError, type GetQueryError } from "../../src/core/sql-database.ts"
import type { SqlMigrations } from "../../src/core/sql-migrations.ts"
import type { DbtyperError } from "../../src/dbtyper-error.ts"
import { mockDriver, sqliteMockDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

const empty = sqlMigrations({ driver: mockDriver })
const emptyLite = sqlMigrations({ driver: sqliteMockDriver })
type Code<E> = E extends DbtyperError<infer C, string> ? C : E

// Check SCHEMA-8: DROP SCHEMA removes the schema and its relations; the keyword changes nothing
const _dropped = empty.apply(`create schema s2; create table s2.t (k text not null); drop schema s2;`).database()
expectType<GetQueryError<typeof _dropped, "select * from s2.t">>(
	toBe<DbtyperError<2207, "Unknown schema or table s2 in FROM">>(),
)
const _cascaded = empty
	.apply(`create schema s2; create table s2.t (k text not null); drop schema s2 cascade;`)
	.database()
expectType<Code<GetQueryError<typeof _cascaded, "select * from s2.t">>>(toBe<2207>())
const _restricted = empty
	.apply(`create schema s2; create table s2.t (k text not null); drop schema if exists s2 restrict;`)
	.database()
expectType<Code<GetQueryError<typeof _restricted, "select * from s2.t">>>(toBe<2207>())
// Check SCHEMA-8: a missing schema is an error unless IF EXISTS
expectType<GetApplyError<typeof empty, "drop schema ghost;">>(
	toBe<DbtyperError<3201, "Schema does not exist; use IF EXISTS">>(),
)
expectType<GetApplyError<typeof empty, "drop schema if exists ghost;">>(toBe<null>())
// Check SCHEMA-8: one name per statement
expectType<Code<GetApplyError<typeof empty, "create schema a; create schema b; drop schema a, b;">>>(toBe<1105>())

// Check SCHEMA-14: CREATE TABLE IF NOT EXISTS on an existing table still checks the new body
const users = empty.apply(`create table users (id uuid not null, name text);`)
const _usersLite = emptyLite.apply(`create table users (id integer not null, name text);`)
const _dup = empty.apply(`create schema auth;`)
expectType<
	GetApplyError<typeof _dup, "create table auth._dup (id text not null); create table auth._dup (id text not null);">
>(toBe<DbtyperError<3202, "Table already exists; use IF NOT EXISTS">>())
const kept = users.apply(`create table if not exists users (id text);`).database()
const _keptRows = await kept.query("select id, name from users")
expectType<typeof _keptRows>(toBe<{ id: string; name: string | null }[]>())
const _missingType = `create table if not exists users (id nosuchtype);` as const
const _dupCol = `create table if not exists users (id int, id int);` as const
const _missingTypePlain = `create table users2 (id nosuchtype);` as const
const _dupColPlain = `create table users2 (id int, id int);` as const
type Err<S extends string, Start = typeof users> = Start extends SqlMigrations<any, any> ? GetApplyError<Start, S> : never
// the same compile error as without IF NOT EXISTS (not null: the body is checked)
expectType<Err<typeof _missingType>>(toBe<Err<typeof _missingTypePlain>>())
expectType<Err<typeof _dupCol>>(toBe<Err<typeof _dupColPlain>>())
expectType<Err<typeof _dupCol, typeof _usersLite>>(toBe<Err<typeof _dupColPlain, typeof _usersLite>>())
const _wrongBodyOk = users.apply(`create table if not exists users (zzz int);`).database()
expectType<Code<GetQueryError<typeof _wrongBodyOk, "select zzz from users">>>(toBe<2300>())

// Check SCHEMA-31: PostgreSQL DROP TABLE a, b and the IF [NOT] EXISTS column forms
const _two = empty.apply(`create table a (x int); create table b (y int); drop table a, b;`).database()
expectType<Code<GetQueryError<typeof _two, "select x from a">>>(toBe<2200>())
expectType<Code<GetQueryError<typeof _two, "select y from b">>>(toBe<2200>())
const t = empty.apply(`create table t (id int, name text);`)
expectType<GetApplyError<typeof t, "alter table t add column if not exists name text">>(toBe<null>())
const _same = await t.apply(`alter table t add column if not exists name text`).database().query("select name from t")
expectType<typeof _same>(toBe<{ name: string | null }[]>())
expectType<GetApplyError<typeof t, "alter table t drop column if exists ghost">>(toBe<null>())
// Check SCHEMA-31: SQLite has none of these forms
expectType<Code<GetApplyError<typeof emptyLite, "create table a (x int); create table b (y int); drop table a, b;">>>(
	toBe<1900>(),
)
