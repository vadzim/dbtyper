// #312: the SQLite half of declaration/postgres.ts (rowid tables, WITHOUT ROWID, STRICT, ALTER TABLE, views).
import { sqlMigrations, migration } from "dbtyper"
import { nodeSqliteDriver } from "dbtyper/sqlite"
import { DatabaseSync } from "node:sqlite"

export const db = sqlMigrations({ driver: nodeSqliteDriver(new DatabaseSync(":memory:")) })
	.apply(
		migration(`
create table users (id integer primary key, name text not null, email text unique, n int default 0, g int generated always as (n+1) stored);
create table kv (key text primary key, value integer not null) without rowid;
create table s (a integer not null, b text) strict;
alter table users add column bio text not null default '';
alter table users rename column n to cnt;
create view uv as select id, name from users;
`),
	)
	.database()

export async function usersWithValues() {
	return db.query(`select u.*, kv.value from users u left join kv on kv.key = u.name`)
}
