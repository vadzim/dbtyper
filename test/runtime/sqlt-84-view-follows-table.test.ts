// Check SQLT-84 against real SQLite (node:sqlite): the view of the Check follows the RENAME COLUMN and the ADD COLUMN
// as the type side (test/dialects/sqlt-84-view-follows-table.test-d.ts) says.
import assert from "node:assert/strict"
import { DatabaseSync } from "node:sqlite"
import { test } from "node:test"

const rows = (db: DatabaseSync, sql: string) =>
	db
		.prepare(sql)
		.all()
		.map(r => ({ ...r }))

test("SQLT-84: a view follows RENAME COLUMN and ADD COLUMN of its table", () => {
	const db = new DatabaseSync(":memory:")
	db.exec(`create table users (id integer primary key, name text not null);
		create view v as select id, name from users;
		alter table users rename column name to nm;
		create view w as select * from users;
		alter table users add column age integer;
		insert into users (id, nm) values (1, 'a');`)
	assert.deepEqual(rows(db, `select * from v`), [{ id: 1, nm: "a" }])
	assert.deepEqual(rows(db, `select * from w`), [{ id: 1, nm: "a", age: null }])
})

test("SQLT-84: a `*` view loses a column DROP COLUMN removes", () => {
	const db = new DatabaseSync(":memory:")
	db.exec(`create table users (id integer primary key, name text not null, age integer);
		create view w as select * from users;
		alter table users drop column age;
		insert into users (id, name) values (1, 'a');`)
	assert.deepEqual(rows(db, `select * from w`), [{ id: 1, name: "a" }])
})
