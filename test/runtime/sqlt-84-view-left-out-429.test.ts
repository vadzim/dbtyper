// SQLT-84 (#429, #425 item 1) against real SQLite (node:sqlite): the same chains as
// test/dialects/sqlt-84-view-left-out-429.test-d.ts.
import assert from "node:assert/strict"
import { DatabaseSync } from "node:sqlite"
import { test } from "node:test"

const names = (sql: string) => {
	const db = new DatabaseSync(":memory:")
	db.exec(sql)
	return db
		.prepare(`select * from v`)
		.columns()
		.map(c => c.name)
}
const random = /^AbC:\d+$/u

test("SQLT-84: a taken name that ends in a bare `:` gets `:1`", () => {
	assert.deepEqual(
		names(`create table t (a text, b text); create table u (c text);
			create view v as select t.b as "a:", u.* from t, u; alter table u add column "a:" text;`),
		["a:", "c", "a:1"],
	)
})

const tabs = `create table t2 (abC text); create table t3 (aBc text); create table t4 (aBC text); create table t5 (Abc text);`
const five = ["abc", "abC:1", "aBc:2", "aBC:3", "Abc:4"]

test("SQLT-84: the sixth column of one name comes back when its name is freed", () => {
	const six = `create table t (abc text, b text); ${tabs}
		create view v as select t.abc, t2.*, t3.*, t4.*, t5.*, t.b as AbC from t, t2, t3, t4, t5;`
	const renamed = ["z", "abC", "aBc:1", "aBC:2", "Abc:3", "AbC:4"]
	const created = names(six)
	assert.deepEqual(created.slice(0, 5), five)
	assert.match(created[5] ?? "", random)
	assert.deepEqual(names(`${six} alter table t rename column abc to z;`), renamed)
	assert.deepEqual(
		names(
			`${six} alter table t add column c text; alter table t rename to t0; alter table t0 rename column abc to z;`,
		),
		renamed,
	)
	const stars = `create table t (abc text); ${tabs} create table u (k text);
		create view v as select t.*, t2.*, t3.*, t4.*, t5.*, u.* from t, t2, t3, t4, t5, u; alter table u add column AbC text;`
	assert.deepEqual(names(stars).slice(0, 6), [...five, "k"])
	assert.match(names(stars)[6] ?? "", random)
	assert.deepEqual(names(`${stars} alter table t rename column abc to q;`), [
		"q",
		"abC",
		"aBc:1",
		"aBC:2",
		"Abc:3",
		"k",
		"AbC:4",
	])
	assert.deepEqual(names(`${stars} alter table u rename column AbC to z;`), [...five, "k", "z"])
	assert.deepEqual(names(`${stars} alter table u drop column AbC;`), [...five, "k"])
})

test("SQLT-84: the left-out column of CREATE VIEW comes back when DROP COLUMN frees a name", () => {
	const created = `create table t (abc text, x integer); ${tabs} create table u (AbC text, k text);
		create view v as select t.*, t2.*, t3.*, t4.*, t5.*, u.* from t, t2, t3, t4, t5, u;`
	assert.deepEqual(names(`${created} alter table t drop column abc;`), [
		"x",
		"abC",
		"aBc:1",
		"aBC:2",
		"Abc:3",
		"AbC:4",
		"k",
	])
	assert.deepEqual(names(`${created} alter table u drop column AbC;`), [
		"abc",
		"x",
		"abC:1",
		"aBc:2",
		"aBC:3",
		"Abc:4",
		"k",
	])
})
