// SQLT-86 (#428) against real SQLite (node:sqlite): the chains of
// test/dialects/sqlt-86-view-using-limit-428.test-d.ts, so what dbtyper rejects is what SQLite rejects.
import assert from "node:assert/strict"
import { DatabaseSync } from "node:sqlite"
import { test } from "node:test"

const fresh = (sql: string) => {
	const db = new DatabaseSync(":memory:")
	db.exec(sql)
	return db
}
const rejected = (sql: string, alter: string, message: string | RegExp) =>
	assert.throws(() => fresh(sql).exec(alter), { message })

test("SQLT-86: a view names its USING columns, on both sides; a NATURAL JOIN names none", () => {
	const using = `create table u (a text, n integer); create table w (a text, m integer); create view v as select u.n from u join w using (a);`
	const notBoth = "cannot join using column a - column not present in both tables"
	rejected(using, `alter table u drop column a`, `error in view v after drop column: ${notBoth}`)
	rejected(using, `alter table w drop column a`, `error in view v after drop column: ${notBoth}`)
	rejected(using, `alter table u rename column a to z`, `error in view v after rename: ${notBoth}`)
	rejected(using, `alter table w rename column a to z`, `error in view v after rename: ${notBoth}`)
	fresh(using).exec(`alter table w drop column m`)
	fresh(
		`create table u (a text, n integer); create table w (a text, m integer); create view v as select u.n from u natural join w;`,
	).exec(`alter table u rename column a to z`)
})

test("SQLT-86: USING after a chain and over a subquery names the item SQLite binds the column to", () => {
	const chain = `create table u (a text, n integer); create table w (a text, m integer); create table x (a text, q integer); create view v as select u.n from u join w on u.n = w.m join x using (a);`
	rejected(chain, `alter table x drop column a`, /^error in view v after drop column/)
	fresh(chain).exec(`alter table w drop column a`)
	const sub = `create table u (a text, n integer); create table x (a text, q integer); create view s as select n from (select * from u) b join x using (a);`
	rejected(sub, `alter table u rename column a to z`, /^error in view s after rename/)
})

test("SQLT-86: with two views that use the column, SQLite names the first in creation order", () => {
	const notBoth = "cannot join using column a - column not present in both tables"
	for (const [first, second] of [
		["v", "s"],
		["s", "v"],
	]) {
		const two = `create table u (a text, n integer); create table x (a text, q integer); create view ${first} as select u.n from u join x using (a); create view ${second} as select n from u where a is null;`
		rejected(two, `alter table u drop column a`, `error in view ${first} after drop column: ${notBoth}`)
		rejected(two, `alter table u rename column a to z`, `error in view ${first} after rename: ${notBoth}`)
	}
})

test("SQLT-86: a view names the columns of its LIMIT and OFFSET", () => {
	const limit = `create table u (a text, n integer, k integer); create view v as select a from u limit (select max(n) from u) offset (select min(k) from u);`
	rejected(limit, `alter table u drop column n`, "error in view v after drop column: no such column: n")
	rejected(limit, `alter table u drop column k`, "error in view v after drop column: no such column: k")
	rejected(
		`create table u (a text, n integer); create view v as select a from u limit 1, (select max(n) from u);`,
		`alter table u drop column n`,
		"error in view v after drop column: no such column: n",
	)
	rejected(
		`create table u (a text, n integer); create table w (b text); create view v as select a from u union select b from w limit (select max(n) from u);`,
		`alter table u drop column n`,
		"error in view v after drop column: no such column: n",
	)
})
