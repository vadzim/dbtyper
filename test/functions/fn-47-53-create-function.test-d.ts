// FN-47…FN-53: functions declared by CREATE FUNCTION in PostgreSQL migrations (verification/functions.md, spec
// branch design/user-functions ab9a0c3).
import { sqlMigrations, type GetApplyError, type GetQueryError } from "../../src/core/sql-database.ts"
import type { DbtyperError } from "../../src/dbtyper-error.ts"
import { mockDriver, sqliteDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

const base = sqlMigrations({ driver: mockDriver }).apply(
	`create table users (id integer not null, name text not null, email text);
	 create table items (id integer not null, tags text[]);
	 create function slug(t text) returns text language sql strict immutable as $$ select lower(t) $$;
	 create function pick(n integer) returns text language plpgsql as $$ begin return null; end $$;
	 create function tags_of(uid integer) returns table (tag text, weight integer) language sql as $$ select 'a', 1 $$;`,
)
const db = base.database()

// FN-47
const _fn47 = await db.query(`select slug(name) as s from users`)
expectType<typeof _fn47>(toBe<{ s: string }[]>())
const _fn47view = await base
	.apply(`create view v as select slug(name) as s from users`)
	.database()
	.query(`select s from v`)
expectType<typeof _fn47view>(toBe<{ s: string }[]>())
const _other = base.apply(`create schema app; create function app.f() returns integer language sql as $$ select 1 $$;`)
const _q47 = `select f()` as const
expectType<GetQueryError<ReturnType<typeof _other.database>, typeof _q47>["__sql_parser_error_code__"]>(toBe<3619>())
const atomic = base.apply(
	`create function g() returns integer language sql begin atomic select 1; select 2; end; create table after_g (id integer);`,
)
const _fn47atomic = await atomic.database().query(`select id from after_g`)
expectType<typeof _fn47atomic>(toBe<{ id: number | null }[]>())
const _fn47body = base.apply(`create function bad() returns integer language sql as $$ selec 1 $$;`)
expectType<GetApplyError<typeof base, `create function bad() returns integer language sql as $$ selec 1 $$;`>>(
	toBe<null>(),
)
void _fn47body

// FN-48
const padDb = base
	.apply(
		`create function pad(s text, n integer default 2) returns text language sql strict as $$ select s $$;
		 create function cat_all(variadic xs text[]) returns text language sql as $$ select '' $$;
		 create type priority as enum ('low', 'high');
		 create function p(x priority) returns priority language sql strict as $$ select x $$;`,
	)
	.database()
const _fn48 = await padDb.query(`select pad(name) as a, pad(name, 3) as b from users`)
expectType<typeof _fn48>(toBe<{ a: string; b: string }[]>())
const _q48 = `select pad(id) from users` as const
expectType<GetQueryError<typeof padDb, typeof _q48>["__sql_parser_error_code__"]>(toBe<3622>())
const _fn48v = await padDb.query(`select cat_all('a', 'b', 'c') as c`)
expectType<typeof _fn48v>(toBe<{ c: string | null }[]>())
const _q48ghost = `create function f(x ghost_type) returns text language sql as $$ select '' $$;` as const
expectType<GetApplyError<typeof base, typeof _q48ghost>>(
	toBe<DbtyperError<3625, "Unknown type ghost_type in the declaration of f">>(),
)
const _fn48enum = await padDb.query(`select p(:x) as r`, { x: "low" as const })
expectType<typeof _fn48enum>(toBe<{ r: "low" | "high" }[]>())
// @ts-expect-error FN-48: `:x` is "low" | "high"
await padDb.query(`select p(:x) as r`, { x: "mid" as const })

// FN-49
const _fn49 = await db.query(`select slug(name) as a, slug(email) as b, pick(1) as c from users`)
expectType<typeof _fn49>(toBe<{ a: string; b: string | null; c: string | null }[]>())
const _fn49table = await db.query(`select * from tags_of(1)`)
expectType<typeof _fn49table>(toBe<{ tag: string | null; weight: number | null }[]>())
const usDb = base
	.apply(
		`create function us() returns setof users language sql as $$ select * from users $$;
		 create function ids() returns setof integer language sql strict as $$ select 1 $$;
		 create function touch() returns void language sql as $$ select $$;`,
	)
	.database()
const _fn49us = await usDb.query(`select * from us()`)
expectType<typeof _fn49us>(toBe<{ id: number; name: string; email: string | null }[]>())
const _q49 = `select us()` as const
expectType<GetQueryError<typeof usDb, typeof _q49>>(toBe<DbtyperError<3623, "us returns a table; use it in FROM">>())
const _fn49ids = await usDb.query(`select i from ids() as i`)
expectType<typeof _fn49ids>(toBe<{ i: number }[]>())
const _fn49void = await usDb.query(`select touch() as t`)
expectType<typeof _fn49void>(toBe<{ t: string }[]>())

// FN-50
const outDb = base
	.apply(
		`create function mm(out lo integer, out hi integer) language sql as $$ select 1, 2 $$;
		 create function one(in x integer, out y text) language sql as $$ select '' $$;
		 create function two(out integer, out text) returns setof record language sql as $$ select 1, '' $$;`,
	)
	.database()
const _fn50 = await outDb.query(`select * from mm()`)
expectType<typeof _fn50>(toBe<{ lo: number | null; hi: number | null }[]>())
const _fn50one = await outDb.query(`select one(1) as y`)
expectType<typeof _fn50one>(toBe<{ y: string | null }[]>())
const _fn50two = await outDb.query(`select * from two()`)
expectType<typeof _fn50two>(toBe<{ column1: number | null; column2: string | null }[]>())

// FN-51
const polyChain = base.apply(
	`create function first_of(a anyarray) returns anyelement language sql as $$ select a[1] $$;
	 create function trg() returns trigger language plpgsql as $$ begin return new; end $$;`,
)
const _polyDb = polyChain.database()
const _q51 = `select first_of(tags) from items` as const
expectType<GetQueryError<typeof _polyDb, typeof _q51>>(
	toBe<DbtyperError<3627, "Signature of first_of is not typed (anyarray); declare first_of in the functions map">>(),
)
const mapped = sqlMigrations({
	driver: mockDriver,
	functions: { first_of: { args: ["text[]"], returns: "text", nullable: true } },
})
	.apply(
		`create table items (id integer not null, tags text[]);
		 create function first_of(a anyarray) returns anyelement language sql as $$ select a[1] $$;`,
	)
	.database()
const _fn51 = await mapped.query(`select first_of(tags) as f from items`)
expectType<typeof _fn51>(toBe<{ f: string | null }[]>())
const _q51trg = `select trg()` as const
expectType<GetQueryError<typeof _polyDb, typeof _q51trg>["__sql_parser_error_code__"]>(toBe<3619>())

// FN-52
const over = base.apply(`create function slug(t integer) returns text language sql strict as $$ select '' $$;`)
const _fn52 = await over.database().query(`select slug(id) as a, slug(name) as b from users`)
expectType<typeof _fn52>(toBe<{ a: string; b: string }[]>())
const _fn52replace = await base
	.apply(`create or replace function slug(t text) returns text language sql as $$ select t $$;`)
	.database()
	.query(`select slug(name) as s from users`)
expectType<typeof _fn52replace>(toBe<{ s: string | null }[]>())
const _q52dup = `create function slug(t text) returns text language sql as $$ select t $$;` as const
expectType<GetApplyError<typeof base, typeof _q52dup>>(toBe<DbtyperError<3628, "Function slug(text) already exists">>())
const _dropped = base.apply(`drop function slug(text);`).database()
const _q52gone = `select slug(name) from users` as const
expectType<GetQueryError<typeof _dropped, typeof _q52gone>["__sql_parser_error_code__"]>(toBe<3619>())
expectType<GetApplyError<typeof over, `drop function slug;`>>(
	toBe<DbtyperError<3629, "Function slug is not unique; give its argument types">>(),
)
expectType<GetApplyError<typeof base, `drop function slug(integer);`>>(
	toBe<DbtyperError<3629, "Function slug(integer) does not exist">>(),
)
expectType<GetApplyError<typeof base, `drop function if exists slug(integer);`>>(toBe<null>())
const renamed = base.apply(`alter function pick(integer) rename to choose;`).database()
const _fn52choose = await renamed.query(`select choose(1) as c`)
expectType<typeof _fn52choose>(toBe<{ c: string | null }[]>())
const _q52pick = `select pick(1)` as const
expectType<GetQueryError<typeof renamed, typeof _q52pick>["__sql_parser_error_code__"]>(toBe<3619>())
const owned = base.apply(`alter function pick(integer) owner to app;`).database()
const _fn52owner = await owned.query(`select pick(1) as c`)
expectType<typeof _fn52owner>(toBe<{ c: string | null }[]>())

// FN-53
const winning = sqlMigrations({
	driver: mockDriver,
	functions: { pick: { args: ["integer"], returns: "text", nullable: false } },
}).apply(
	`create table users (id integer not null, name text not null, email text);
	 create function pick(n integer) returns text language plpgsql as $$ begin return null; end $$;`,
)
const _fn53 = await winning.database().query(`select pick(1) as c`)
expectType<typeof _fn53>(toBe<{ c: string }[]>())
const _fn53drop = await winning.apply(`drop function pick(integer);`).database().query(`select pick(1) as c`)
expectType<typeof _fn53drop>(toBe<{ c: string }[]>())
const _fn53lower = await base
	.apply(`create function lower(x integer) returns integer language sql as $$ select x $$;`)
	.database()
	.query(`select lower(name) as l from users`)
expectType<typeof _fn53lower>(toBe<{ l: string }[]>())
const _proc = base.apply(`create procedure p() language sql as $$ select 1 $$;`).database()
const _q53p = `select p()` as const
expectType<GetQueryError<typeof _proc, typeof _q53p>["__sql_parser_error_code__"]>(toBe<3619>())
// FN-53: SQLite has no CREATE FUNCTION: the other-dialect error 1900 (DSEL-5) with the hint, and calls stay 3619
const _sqliteBase = sqlMigrations({ driver: sqliteDriver }).apply(`create table users (id integer not null);`)
expectType<GetApplyError<typeof _sqliteBase, `create function f() returns integer as 'x';`>>(
	toBe<
		DbtyperError<
			1900,
			"CREATE FUNCTION is PostgreSQL-only; this database is SQLite. Declare it in the functions map"
		>
	>(),
)
const _q53s = `select f()` as const
expectType<GetQueryError<ReturnType<typeof _sqliteBase.database>, typeof _q53s>["__sql_parser_error_code__"]>(
	toBe<3619>(),
)

// FN-48, FN-49, FN-Q10: a composite result and a schema-qualified type are declared by name; a call is 3627
const _notRead = base
	.apply(
		`create type pair as (a integer, b text);
		 create schema app;
		 create type app.mood as enum ('ok', 'bad');
		 create function mk() returns pair language sql as $$ select 1, 'x' $$;
		 create function mks() returns setof pair language sql as $$ select 1, 'x' $$;
		 create function md(x app.mood) returns text language sql as $$ select '' $$;
		 create function rm() returns app.mood language sql as $$ select 'ok' $$;`,
	)
	.database()
expectType<GetQueryError<typeof _notRead, `select mk()`>>(
	toBe<DbtyperError<3627, "Signature of mk is not typed (pair); declare mk in the functions map">>(),
)
expectType<GetQueryError<typeof _notRead, `select * from mks()`>["__sql_parser_error_code__"]>(toBe<3627>())
expectType<GetQueryError<typeof _notRead, `select md('ok')`>>(
	toBe<DbtyperError<3627, "Signature of md is not typed (app.mood); declare md in the functions map">>(),
)
expectType<GetQueryError<typeof _notRead, `select rm()`>["__sql_parser_error_code__"]>(toBe<3627>())
const mappedMd = sqlMigrations({
	driver: mockDriver,
	functions: { md: { args: ["text"], returns: "text", nullable: false } },
})
	.apply(
		`create schema app;
		 create type app.mood as enum ('ok', 'bad');
		 create function md(x app.mood) returns text language sql as $$ select '' $$;`,
	)
	.database()
const _fnq10 = await mappedMd.query(`select md('ok') as m`)
expectType<typeof _fnq10>(toBe<{ m: string }[]>())
