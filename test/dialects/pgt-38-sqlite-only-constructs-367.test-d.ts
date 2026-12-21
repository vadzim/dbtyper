// PGT-38 (#367): the SQLite-only constructs the parsers and the lexer check, in a PostgreSQL chain with the tables
// they name: each is dbtyper:1901; `tags[1]` is a subscript, typed as the element, nullable.
import { sqlMigrations, type GetApplyError, type GetQueryError } from "../../src/core/sql-database.ts"
import type { DbtyperError } from "../../src/dbtyper-error.ts"
import { mockDriver, sqliteMockDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

const pg = sqlMigrations({ driver: mockDriver })
	.apply(`create table users (id text not null, name text not null); create table t2 (tags text[] not null);`)
	.database()
const migrations = sqlMigrations({ driver: mockDriver })
type Err<S extends string> = GetQueryError<typeof pg, S>
type Mig<S extends string> = GetApplyError<typeof migrations, S>

expectType<Mig<"create virtual table ft using fts5(body)">>(
	toBe<DbtyperError<1901, "CREATE VIRTUAL TABLE is SQLite-only; this database is PostgreSQL">>(),
)
expectType<Mig<"create view if not exists v as select 1 as a">>(
	toBe<
		DbtyperError<
			1901,
			"CREATE VIEW IF NOT EXISTS is SQLite-only; this database is PostgreSQL. Use CREATE OR REPLACE VIEW"
		>
	>(),
)
expectType<Err<"select [name] from users">>(
	toBe<
		DbtyperError<
			1901,
			'`[name]` quoted identifier is SQLite-only; this database is PostgreSQL. Use a double-quoted identifier ("name")'
		>
	>(),
)
expectType<GetQueryError<typeof pg, "select name from users where id = @id", { id: "1" }>>(
	toBe<DbtyperError<1901, "`@name` parameter is SQLite-only; this database is PostgreSQL. Use :name or $n">>(),
)
expectType<Err<"select name from users where name glob 'a*'">>(
	toBe<DbtyperError<1901, "GLOB is SQLite-only; this database is PostgreSQL. Use LIKE or ~">>(),
)
expectType<Mig<"create table t (id integer primary key autoincrement)">>(
	toBe<
		DbtyperError<1901, "AUTOINCREMENT is SQLite-only; this database is PostgreSQL. Use GENERATED … AS IDENTITY">
	>(),
)
expectType<Mig<"create table t (id integer primary key) strict">>(
	toBe<DbtyperError<1901, "STRICT is SQLite-only; this database is PostgreSQL">>(),
)
expectType<Mig<"create table t (id integer primary key) without rowid">>(
	toBe<DbtyperError<1901, "WITHOUT ROWID is SQLite-only; this database is PostgreSQL">>(),
)
expectType<Err<"select name from users limit 1, 2">>(
	toBe<DbtyperError<1901, "LIMIT m, n is SQLite-only; this database is PostgreSQL. Use LIMIT n OFFSET m">>(),
)

// a subscript of an array column, also qualified and in an expression
const _sub = await pg.query("select tags[1] as t, t2.tags[2] || 'x' as u from t2 where tags[1] = 'a'")
expectType<typeof _sub>(toBe<{ t: string | null; u: string | null }[]>())
// `glob` that ends a select item is an alias
const _alias = await pg.query("select name glob from users")
expectType<typeof _alias>(toBe<{ glob: string }[]>())

// the same SQL stays valid in a SQLite chain
const lite = sqlMigrations({ driver: sqliteMockDriver })
	.apply(`create table users (id text not null, name text not null);`)
	.database()
const _glob = await lite.query("select name from users where name glob 'a*' limit 1, 2")
expectType<typeof _glob>(toBe<{ name: string }[]>())
const _bracket = await lite.query("select [name] from users where id = @id", { id: "1" })
expectType<typeof _bracket>(toBe<{ name: string }[]>())
