// SCHEMA-33, SCHEMA-34, SCHEMA-35, SCHEMA-36, SCHEMA-37, SCHEMA-38, SCHEMA-26, UX-6 (#222): the untyped migration step
// `.applyUntyped(sql, { effect, name })` and the types-only `.declare(effect)`, both dialects.
import { readFile } from "node:fs/promises"
import { sqlMigrations, type GetApplyError, type GetEffectError } from "../../src/core/sql-database.ts"
import type { DbtyperError } from "../../src/dbtyper-error.ts"
import { mockDriver, sqliteDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

const pg = sqlMigrations({ driver: mockDriver })
const lite = sqlMigrations({ driver: sqliteDriver })

// Check SCHEMA-33: the SQL of an untyped step is never parsed, later steps are typed as usual (both dialects)
const trigger = "create trigger tr after insert on t begin select raise(ignore); end; this is not sql at all"
{
	const db = lite
		.apply("create table t (id integer not null);")
		.applyUntyped(trigger)
		.apply("alter table t add column n integer;")
		.database()
	const _rows1 = await db.query("select id, n from t")
	expectType<typeof _rows1>(toBe<{ id: number; n: number | null }[]>())
}
{
	const db = pg
		.apply("create table t (id integer not null);")
		.applyUntyped(trigger)
		.apply("alter table t add column n integer;")
		.database()
	const _rows1b = await db.query("select id, n from t")
	expectType<typeof _rows1b>(toBe<{ id: number; n: number | null }[]>())
}
// Check SCHEMA-33: `sql` of type `string` (read at runtime) compiles
declare const f: string
declare const ddl: string
lite.apply("create table t (id integer not null);").applyUntyped(await readFile(f, "utf8"))
// Check SCHEMA-33: without `effect`, `select * from t` keeps its type
{
	const before = lite.apply("create table t (id integer not null, name text);")
	const after = before.applyUntyped("update t set name = 'x';", { name: "002" })
	const a = before.database()
	const b = after.database()
	const _rows2 = await b.query("select * from t")
	const _rows3 = await a.query("select * from t")
	expectType<typeof _rows2>(toBe<typeof _rows3>())
}

// Check SCHEMA-34: PostgreSQL partitioned table, the effect declares the parent only
{
	const db = pg
		.applyUntyped(
			"create table events (id bigint not null, at timestamptz not null) partition by range (at); create table events_2026 partition of events for values from ('2026-01-01') to ('2027-01-01');",
			{ effect: "create table events (id bigint not null, at timestamptz not null);" },
		)
		.database()
	const _rows4 = await db.query("select id, at from events")
	expectType<typeof _rows4>(toBe<{ id: string; at: Date }[]>())
	// @ts-expect-error dbtyper:2200, events_2026 is not declared
	await db.query("select * from events_2026")
}
// Check SCHEMA-34: SQLite R-Tree virtual table declared as a plain table
{
	const db = lite
		.applyUntyped("create virtual table spots using rtree(id, min_x, max_x);", {
			effect: "create table spots (id integer, min_x real, max_x real);",
		})
		.database()
	const _rows5 = await db.query("select min_x from spots")
	expectType<typeof _rows5>(toBe<{ min_x: number | null }[]>())
}
// Check SCHEMA-34: other-dialect syntax in an effect is the same error as in `apply`
{
	const arrays = "create table t (id int, tags text[]);"
	expectType<GetEffectError<typeof lite, typeof arrays>>(toBe<GetApplyError<typeof lite, typeof arrays>>())
	expectType<GetEffectError<typeof lite, typeof arrays>>(
		toBe<
			DbtyperError<1900, "Array type `T[]` is PostgreSQL-only; this database is SQLite. Use a JSON TEXT column">
		>(),
	)
	// @ts-expect-error dbtyper:1900 on the effect
	lite.applyUntyped("x", { effect: arrays })
}

// Check SCHEMA-35: errors of a malformed effect
{
	const base = pg.apply("create table t (id integer not null);")
	type E<S extends string> = GetEffectError<typeof base, S>
	expectType<E<"alter table missing add column c int;">>(
		toBe<GetApplyError<typeof base, "alter table missing add column c int;">>(),
	)
	expectType<E<"alter table missing add column c int;">>(toBe<DbtyperError<3203, "Table does not exist">>())
	// @ts-expect-error dbtyper:3203 on the effect property
	base.applyUntyped("x", { effect: "alter table missing add column c int;" })
	expectType<E<"selec 1;">>(toBe<GetApplyError<typeof base, "selec 1;">>())
	expectType<E<"selec 1;">["__sql_parser_error_code__"]>(toBe<1931>())
	expectType<E<"insert into t (id) values (1);">>(
		toBe<
			DbtyperError<
				6000,
				"The effect of an untyped migration states schema changes only; INSERT is not one. Put data changes in the migration's SQL"
			>
		>(),
	)
	// @ts-expect-error dbtyper:6000
	base.applyUntyped("x", { effect: "insert into t (id) values (1);" })
	expectType<E<"select 1;">["__sql_parser_error_code__"]>(toBe<6000>())
	expectType<E<"with a as (select 1 as x) select x from a;">>(
		toBe<
			DbtyperError<
				6000,
				"The effect of an untyped migration states schema changes only; WITH is not one. Put data changes in the migration's SQL"
			>
		>(),
	)
	expectType<E<"update t set id = 1;">["__sql_parser_error_code__"]>(toBe<6000>())
	expectType<E<"delete from t;">["__sql_parser_error_code__"]>(toBe<6000>())
	expectType<E<"create table u (id int); delete from t;">["__sql_parser_error_code__"]>(toBe<6000>())
	expectType<E<typeof ddl>>(
		toBe<
			DbtyperError<
				6001,
				"The effect of an untyped migration must be a string literal or migration(...), so that dbtyper can read it"
			>
		>(),
	)
	// @ts-expect-error dbtyper:6001
	base.applyUntyped("x", { effect: ddl })
	expectType<E<" -- nothing\n;">>(
		toBe<
			DbtyperError<
				6002,
				"The effect of an untyped migration has no statements; leave it out if the migration changes no schema"
			>
		>(),
	)
	// @ts-expect-error dbtyper:6002
	base.applyUntyped("x", { effect: " -- nothing\n;" })
	// @ts-expect-error dbtyper:6002
	base.declare("")
	// @ts-expect-error dbtyper:6001
	base.declare(ddl)
	// skipped statements are stepped over as in `apply`
	const ok = base.applyUntyped("x", { effect: "create index i on t (id); create table u (id int);" }).database()
	const _rows6 = await ok.query("select id from u")
	expectType<typeof _rows6>(toBe<{ id: number | null }[]>())
}

// Check SCHEMA-36: a chain that starts from a declared schema
{
	const db = lite
		.declare("create table users (id integer not null, email text not null);")
		.apply("alter table users add column name text;")
		.database()
	const _rows7 = await db.query("select id, email, name from users")
	expectType<typeof _rows7>(toBe<{ id: number; email: string; name: string | null }[]>())
	const auth = pg.declare("create schema auth; create table auth.users (id uuid not null);").database()
	const _rows8 = await auth.query("select id from auth.users")
	expectType<typeof _rows8>(toBe<{ id: string }[]>())
}

// Check SCHEMA-37: the declared effect wins over the untyped SQL, with no error
{
	const db = pg
		.apply("create table t (id int not null)")
		.applyUntyped("alter table t add column x text;", { effect: "alter table t add column x integer;" })
		.database()
	const _rows9 = await db.query("select x from t")
	expectType<typeof _rows9>(toBe<{ x: number | null }[]>())
}

// Check SCHEMA-38: a declared table is the same as one created by `apply`
{
	const u = "create table u (id integer primary key, name text not null, created text default 'now');"
	const declared = lite.applyUntyped("x", { effect: u }).database()
	const applied = lite.apply(u).database()
	const _rows10 = await declared.query("select * from u")
	const _rows11 = await applied.query("select * from u")
	expectType<typeof _rows10>(toBe<typeof _rows11>())
	const _rows12 = await declared.query("select * from u")
	expectType<typeof _rows12>(toBe<{ id: number; name: string; created: string | null }[]>())
	await declared.query("insert into u (name) values ('a')")
	// @ts-expect-error the same NOT NULL error as on a table created by `apply`
	await declared.query("insert into u (id) values (1)")
	// @ts-expect-error
	await applied.query("insert into u (id) values (1)")
	const m = pg
		.applyUntyped("x", { effect: "create type mood as enum ('ok', 'sad'); create table m (v mood not null);" })
		.database()
	const _rows13 = await m.query("select v from m")
	expectType<typeof _rows13>(toBe<{ v: "ok" | "sad" }[]>())
}

// Check SCHEMA-26: the schema inputs are SQL and the DDL effect only
{
	const db = pg
		.apply("create table t (id int not null)")
		.applyUntyped("alter table t add column name text default 'x';", {
			effect: "alter table t add column name text;",
		})
		.database()
	const _rows14 = await db.query("select id, name from t")
	expectType<typeof _rows14>(toBe<{ id: number; name: string | null }[]>())
}

// Check UX-6: an effect error is reported on the `effect` property, with the `apply` code
{
	const base = pg.apply("create table users (id integer not null);")
	expectType<GetEffectError<typeof base, "create table t as select nope from users">["__sql_parser_error_code__"]>(
		toBe<2300>(),
	)
	base.applyUntyped("x", {
		// @ts-expect-error dbtyper:2300 on this line, the effect property
		effect: "create table t as select nope from users",
	})
}
