// Regression (#398): what test/regression/scope-entry-marks-398.test-d.ts accepts and rejects, run on a real
// in-memory SQLite with both drivers' handles (SQLT-59, SQLT-15, CORE-9).
import assert from "node:assert/strict"
import { DatabaseSync } from "node:sqlite"
import { describe, test } from "node:test"
import BetterSqlite3Database from "better-sqlite3"

type Handle = { exec(sql: string): void; prepare(sql: string): { all(): unknown[] } }
const BetterSqlite3 = BetterSqlite3Database as unknown as new (path: string) => Handle

const handles: Array<[string, () => Handle]> = [
	["better-sqlite3", () => new BetterSqlite3(":memory:")],
	["node:sqlite", () => new DatabaseSync(":memory:") as unknown as Handle],
]

const schema = `create table t (id integer primary key, v text); create table u (id integer primary key, w text);
create table z (k text); insert into t values (1, 'a'); insert into u values (2, 'b'); insert into z values ('k');
create virtual table d1 using fts5(body, x); create virtual table d2 using fts5(body, y);
insert into d1 values ('a b', 'q'); insert into d2 values ('a b', 'r');`

for (const [name, make] of handles) {
	describe(name, () => {
		test("SQLT-59: MATCH reads the merged column of an inner, left or natural join", () => {
			const h = make()
			h.exec(schema)
			for (const q of [
				`select x from d1 join d2 using (body) where body match 'a'`,
				`select x from d1 left join d2 using (body) where body match 'a'`,
				`select x from d1 natural join d2 where body match 'a'`,
				`select x from d1 join d2 using (body) left join t on 1 where body match 'a'`,
			])
				assert.equal(h.prepare(q).all().length, 1, q)
		})
		test("SQLT-59: not that of a full join", () => {
			const h = make()
			h.exec(schema)
			assert.throws(() => h.prepare(`select x from d1 full join d2 using (body) where body match 'a'`).all())
		})
		test("SQLT-15, CORE-9: rowid is no USING column, and NATURAL JOIN does not merge it", () => {
			const h = make()
			h.exec(schema)
			assert.throws(() => h.prepare(`select t.v from t join u using (rowid)`).all(), /rowid/)
			assert.throws(() => h.prepare(`select z.k from z join z as z2 using (rowid)`).all(), /rowid/)
			assert.throws(() => h.prepare(`select rowid as b from t natural join u`).all(), /ambiguous/)
			assert.equal(h.prepare(`select z2.rowid as a from z natural join z as z2`).all().length, 1)
		})
	})
}
