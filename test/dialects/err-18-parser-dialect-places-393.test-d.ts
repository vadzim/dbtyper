// Check lines of ERR-18 (#393, spec errors.md "Where the error is"): an other-dialect error (1900, 1901) raised by a
// parser branch (`DbDialectOnlyError`) points at the first token of its construct, the marker spanning the phrase as
// written; it used to fall back to the first word of the statement.
import { sqlMigrations, type CheckedSql } from "../../src/index.ts"
import { mockDriver, sqliteDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

const schema = `create table users (id integer not null, name text);`
export const lite = sqlMigrations({ driver: sqliteDriver }).apply(schema).database()
export const pg = sqlMigrations({ driver: mockDriver }).apply(schema).database()

expectType<CheckedSql<typeof lite, `select id from users for update`>>(
	toBe<"error [dbtyper:1900]: FOR UPDATE is PostgreSQL-only; this database is SQLite. SQLite has no row locks: omit it (line 1, col 22): select id from users ▶for update◀">(),
)
expectType<CheckedSql<typeof lite, `delete from users using items where items.id = users.id`>>(
	toBe<"error [dbtyper:1900]: DELETE … USING is PostgreSQL-only; this database is SQLite. Use a subquery (line 1, col 19): delete from users ▶using◀ items where items.id =…">(),
)
expectType<CheckedSql<typeof lite, `create table s3 (id int primary key, n int default now())`>>(
	toBe<"error [dbtyper:1900]: DEFAULT expression without parentheses is PostgreSQL-only; this database is SQLite. Write DEFAULT (expression) (line 1, col 52): …key, n int default ▶now()◀)">(),
)
expectType<CheckedSql<typeof pg, `select [name] from users`>>(
	toBe<'error [dbtyper:1901]: `[name]` quoted identifier is SQLite-only; this database is PostgreSQL. Use a double-quoted identifier ("name") (line 1, col 8): select ▶[name]◀ from users'>(),
)
expectType<CheckedSql<typeof pg, `select id from users limit 1, 2`>>(
	toBe<"error [dbtyper:1901]: LIMIT m, n is SQLite-only; this database is PostgreSQL. Use LIMIT n OFFSET m (line 1, col 29): …id from users limit 1▶,◀ 2">(),
)
expectType<CheckedSql<typeof lite, `alter table users attach partition p default`>>(
	toBe<"error [dbtyper:1900]: ATTACH / DETACH PARTITION is PostgreSQL-only; this database is SQLite (line 1, col 19): alter table users ▶attach partition◀ p default">(),
)
expectType<CheckedSql<typeof lite, `alter table users alter column name type int`>>(
	toBe<"error [dbtyper:1900]: ALTER COLUMN is PostgreSQL-only; this database is SQLite. Rebuild the table (create, copy, drop, rename) (line 1, col 37): …users alter column name ▶type◀ int">(),
)
expectType<CheckedSql<typeof lite, `alter table users alter column name set default 'x'`>>(
	toBe<"error [dbtyper:1900]: ALTER COLUMN is PostgreSQL-only; this database is SQLite. Rebuild the table (create, copy, drop, rename) (line 1, col 37): …users alter column name ▶set default◀ 'x'">(),
)
expectType<CheckedSql<typeof lite, `select abs(x => 1) from users`>>(
	toBe<"error [dbtyper:1900]: Named argument `name => value` is PostgreSQL-only; this database is SQLite. Pass the argument by position (line 1, col 12): select abs(▶x◀ => 1) from users">(),
)
expectType<CheckedSql<typeof pg, `create view if not exists v as select id from users`>>(
	toBe<"error [dbtyper:1901]: CREATE VIEW IF NOT EXISTS is SQLite-only; this database is PostgreSQL. Use CREATE OR REPLACE VIEW (line 1, col 13): create view ▶if not exists◀ v as select id from…">(),
)
expectType<CheckedSql<typeof pg, `create table t2 (id int) without rowid`>>(
	toBe<"error [dbtyper:1901]: WITHOUT ROWID is SQLite-only; this database is PostgreSQL (line 1, col 26): …table t2 (id int) ▶without rowid◀">(),
)
expectType<CheckedSql<typeof lite, `create table t2 (id int) partition by range (id)`>>(
	toBe<"error [dbtyper:1900]: PARTITION BY / PARTITION OF is PostgreSQL-only; this database is SQLite (line 1, col 26): …table t2 (id int) ▶partition by◀ range (id)">(),
)
expectType<CheckedSql<typeof lite, `drop table users, items`>>(
	toBe<"error [dbtyper:1900]: DROP of a name list is PostgreSQL-only; this database is SQLite. Use one DROP statement per name (line 1, col 17): drop table users▶,◀ items">(),
)
expectType<CheckedSql<typeof lite, `select percentile_cont(0.5) within group (order by id) from users`>>(
	toBe<"error [dbtyper:1900]: WITHIN GROUP is PostgreSQL-only; this database is SQLite (line 1, col 29): …percentile_cont(0.5) ▶within group◀ (order by id) from…">(),
)
expectType<CheckedSql<typeof lite, `alter table users drop column if exists name`>>(
	toBe<"error [dbtyper:1900]: IF [NOT] EXISTS on a column is PostgreSQL-only; this database is SQLite (line 1, col 31): …table users drop column ▶if exists◀ name">(),
)
expectType<CheckedSql<typeof pg, `select id from users indexed by ix`>>(
	toBe<"error [dbtyper:1901]: INDEXED BY is SQLite-only; this database is PostgreSQL. Omit it (line 1, col 22): select id from users ▶indexed by◀ ix">(),
)
expectType<CheckedSql<typeof pg, `select id from users not indexed`>>(
	toBe<"error [dbtyper:1901]: INDEXED BY is SQLite-only; this database is PostgreSQL. Omit it (line 1, col 22): select id from users ▶not indexed◀">(),
)
expectType<CheckedSql<typeof lite, `select id from users where id = any (select 1)`>>(
	toBe<"error [dbtyper:1900]: `ANY`/`ALL`/`SOME` comparison is PostgreSQL-only; this database is SQLite. Use IN (…) or a subquery with EXISTS (line 1, col 33): …from users where id = ▶any◀ (select 1)">(),
)
expectType<CheckedSql<typeof pg, `select id from users where name glob 'a*'`>>(
	toBe<"error [dbtyper:1901]: GLOB is SQLite-only; this database is PostgreSQL. Use LIKE or ~ (line 1, col 33): …from users where name ▶glob◀ 'a*'">(),
)
expectType<CheckedSql<typeof pg, `create virtual table t using fts5(a)`>>(
	toBe<"error [dbtyper:1901]: CREATE VIRTUAL TABLE is SQLite-only; this database is PostgreSQL (line 1, col 8): create ▶virtual table◀ t using fts5(a)">(),
)
expectType<CheckedSql<typeof lite, `select distinct on (id) id from users`>>(
	toBe<"error [dbtyper:1900]: DISTINCT ON is PostgreSQL-only; this database is SQLite. Use a window function or GROUP BY (line 1, col 8): select ▶distinct on◀ (id) id from users">(),
)
expectType<CheckedSql<typeof pg, `create table t2 (id integer primary key autoincrement)`>>(
	toBe<"error [dbtyper:1901]: AUTOINCREMENT is SQLite-only; this database is PostgreSQL. Use GENERATED … AS IDENTITY (line 1, col 41): …(id integer primary key ▶autoincrement◀)">(),
)
