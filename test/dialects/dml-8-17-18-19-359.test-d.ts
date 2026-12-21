// #359 Checks DML-8, DML-17, DML-18, DML-19 (verification/dml.md), in both dialects.
import { sqlMigrations, type GetQueryError } from "../../src/core/sql-database.ts"
import type { DbtyperError } from "../../src/dbtyper-error.ts"
import { mockDriver, sqliteMockDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

const ddl = `create table users (id text not null primary key, name text not null, email text);
create view v as select id, name from users;
create table c (k text primary key, n integer not null);`
const pg = sqlMigrations({ driver: mockDriver }).apply(ddl).database()
const lite = sqlMigrations({ driver: sqliteMockDriver }).apply(ddl).database()
type Pg<S extends string> = GetQueryError<typeof pg, S>
type Lite<S extends string> = GetQueryError<typeof lite, S>
type Both<S extends string> = [Pg<S>, Lite<S>]

// Check DML-8: unknown SET column, empty conflict list
expectType<Both<`insert into users (id, name) values ('1', 'A') on conflict (id) do update set ghost = 'x'`>>(
	toBe<
		[
			DbtyperError<2300, "Unknown column ghost in ON CONFLICT DO UPDATE SET">,
			DbtyperError<2300, "Unknown column ghost in ON CONFLICT DO UPDATE SET">,
		]
	>(),
)
expectType<Both<`insert into users (id, name) values ('1', 'A') on conflict () do update set name = 'B'`>>(
	toBe<
		[
			DbtyperError<3302, "ON CONFLICT column list must not be empty">,
			DbtyperError<3302, "ON CONFLICT column list must not be empty">,
		]
	>(),
)
// Check DML-8: an unqualified column in SET is ambiguous on PostgreSQL (3404), the existing row's on SQLite
expectType<Lite<`insert into users (id, name) values ('1', 'A') on conflict (id) do update set name = name || '!'`>>(
	toBe<null>(),
)
expectType<Pg<`insert into users (id, name) values ('1', 'A') on conflict (id) do update set name = name || '!'`>>(
	toBe<DbtyperError<3404, "Ambiguous unqualified column name">>(),
)

// Check DML-8: excluded.<col>, WHERE over the target and excluded, RETURNING
const q = `insert into users (id, name) values ('1', 'A') on conflict (id) do update set name = excluded.name where users.email is null returning id, name`
const _pgRet = await pg.query(q)
expectType<typeof _pgRet>(toBe<{ id: string; name: string }[]>())
const _liteRet = await lite.query(q)
expectType<typeof _liteRet>(toBe<{ id: string; name: string }[]>())
expectType<Both<`insert into users (id, name) values ('1', 'A') on conflict (id) do update set name = excluded.id`>>(
	toBe<[null, null]>(),
)
// Check DML-8: SET values are checked as DML-9 (2507 PostgreSQL, 2510 SQLite), NULL as DML-3 (2700)
type SetKey = Both<`insert into c (k, n) values ('a', 1) on conflict (k) do update set n = excluded.k`>
expectType<SetKey extends [DbtyperError<2507, string>, DbtyperError<2510, string>] ? true : false>(toBe<true>())
type SetNull = Both<`insert into c (k, n) values ('a', 1) on conflict (k) do update set n = null`>
expectType<SetNull extends [DbtyperError<2700, string>, DbtyperError<2700, string>] ? true : false>(toBe<true>())

// Check DML-17: a column listed twice, both dialects
type Dup<Where extends string> = DbtyperError<3306, `Column ${string} is listed more than once in ${Where}`>
type DupBoth<S extends string, Where extends string> = Both<S> extends [Dup<Where>, Dup<Where>] ? true : false
expectType<DupBoth<`insert into users (id, name, id) values ('1', 'a', '2')`, "INSERT">>(toBe<true>())
expectType<Pg<`insert into users (id, name, id) values ('1', 'a', '2')`>>(
	toBe<DbtyperError<3306, "Column id is listed more than once in INSERT">>(),
)
expectType<DupBoth<`update users set name = 'a', name = 'b'`, "UPDATE SET">>(toBe<true>())
expectType<
	DupBoth<
		`insert into users (id, name) values ('1', 'a') on conflict (id) do update set name = 'b', name = 'c'`,
		"ON CONFLICT DO UPDATE SET"
	>
>(toBe<true>())

// Check DML-18: writing to a view, both dialects
type ViewErr<Verb extends string> = DbtyperError<
	3513,
	`Cannot write to view v in ${Verb}; writing to views is not supported`
>
expectType<Both<`insert into v (id, name) values ('1', 'a')`>>(toBe<[ViewErr<"INSERT">, ViewErr<"INSERT">]>())
expectType<Both<`update v set name = 'x'`>>(toBe<[ViewErr<"UPDATE">, ViewErr<"UPDATE">]>())
expectType<Both<`delete from v`>>(toBe<[ViewErr<"DELETE">, ViewErr<"DELETE">]>())

// Check DML-19: alias on the target
const u = `update users as u set name = 'x' where u.id = '1' returning u.id`
const _pgU = await pg.query(u)
expectType<typeof _pgU>(toBe<{ id: string }[]>())
const _liteU = await lite.query(u)
expectType<typeof _liteU>(toBe<{ id: string }[]>())
expectType<Pg<`delete from users u where u.id = '1'`>>(toBe<null>())
type NeedsAs<Verb extends string> = DbtyperError<
	1309,
	`On SQLite the alias of the target table of ${Verb} needs AS: write AS u`
>
expectType<Lite<`update users u set name = 'x'`>>(toBe<NeedsAs<"UPDATE">>())
expectType<Lite<`delete from users u where u.id = '1'`>>(toBe<NeedsAs<"DELETE">>())
type TableName = Both<`update users as u set name = 'x' where users.id = '1'`>
expectType<TableName extends [DbtyperError<2307, string>, DbtyperError<2307, string>] ? true : false>(toBe<true>())
