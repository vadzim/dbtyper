// Check CORE-30 (property), SQLite side: run against a real database (better-sqlite3) with every table empty, then with
// NULLs in every nullable column, every column the query's type gives as non-null holds no NULL in any returned row.
// The type side: test/sqlite/core-30-check-sqlite.test-d.ts.
import assert from "node:assert/strict"
import { createRequire } from "node:module"
import { describe, test } from "node:test"

import { sqlMigrations } from "../../src/core/sql-database.ts"
import { betterSqlite3Driver } from "../../src/sqlite/index.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"
import type BetterSqlite3Database from "better-sqlite3"

const require = createRequire(import.meta.url)
const BetterSqlite3 = require("better-sqlite3") as new (path: string) => BetterSqlite3Database.Database

const schema = `create table users (id integer not null, name text not null, email text);
create table posts (id integer not null, user_id integer not null, title text);
create view totals as select user_id, sum(id) as total from posts group by user_id;`

/** The columns of a row type that are not nullable. */
type NonNullKeys<R> = { [K in keyof R]-?: null extends R[K] ? never : K }[keyof R] & string

/** Users 1 and 2 (2 has no post), posts with NULL titles; every nullable column holds NULL. */
const seedWithNulls = `insert into users values (1, 'a', null), (2, 'b', null);
insert into posts values (1, 1, null), (2, 1, null), (3, 3, null);`

function make(seed: string) {
	const raw = new BetterSqlite3(":memory:")
	raw.exec(schema)
	if (seed) raw.exec(seed)
	return sqlMigrations({ driver: betterSqlite3Driver(raw) })
		.apply(schema)
		.database()
}

function assertNoNull(rows: readonly Record<string, unknown>[], keys: readonly string[], what: string) {
	for (const [i, row] of rows.entries()) {
		for (const k of keys) assert.notEqual(row[k], null, `${what}: row ${i} column ${k}`)
	}
}

describe("CORE-30 (property): a non-null aggregate column holds no NULL (SQLite)", () => {
	for (const [label, seed] of [
		["empty tables", ""],
		["NULLs in every nullable column", seedWithNulls],
	] as const) {
		test(label, async () => {
			const db = make(seed)

			const grouped = await db.query(
				`select user_id, max(p.id) as m, sum(p.id) as s, avg(p.id) as a, group_concat(name) as g, count(*) as c from posts p join users u on u.id = p.user_id group by user_id`,
			)
			const groupedKeys = ["user_id", "m", "s", "a", "g", "c"] as const
			expectType<NonNullKeys<(typeof grouped)[number]>>(toBe<(typeof groupedKeys)[number]>())
			assertNoNull(grouped, groupedKeys, "grouped")

			const ungrouped = await db.query(
				`select max(p.id) as m, sum(p.id) as s, avg(p.id) as a, group_concat(name) as g, count(*) as c from posts p join users u on u.id = p.user_id`,
			)
			const ungroupedKeys = ["c"] as const
			expectType<NonNullKeys<(typeof ungrouped)[number]>>(toBe<(typeof ungroupedKeys)[number]>())
			assertNoNull(ungrouped, ungroupedKeys, "ungrouped")

			const outer = await db.query(
				`select u.id, max(p.id) as m from users u left join posts p on p.user_id = u.id group by u.id`,
			)
			const outerKeys = ["id"] as const
			expectType<NonNullKeys<(typeof outer)[number]>>(toBe<(typeof outerKeys)[number]>())
			assertNoNull(outer, outerKeys, "outer")

			const kept = await db.query(
				`select user_id, max(title) as t, max(id) filter (where id > 1) as f from posts group by user_id`,
			)
			const keptKeys = ["user_id"] as const
			expectType<NonNullKeys<(typeof kept)[number]>>(toBe<(typeof keptKeys)[number]>())
			assertNoNull(kept, keptKeys, "kept")

			const view = await db.query(`select total from totals`)
			const viewKeys = ["total"] as const
			expectType<NonNullKeys<(typeof view)[number]>>(toBe<(typeof viewKeys)[number]>())
			assertNoNull(view, viewKeys, "view")

			// the Check's `json_group_object(title, id)` with a NULL label is a run-time error in SQLite, so the label is coalesced
			// two literal queries, not a template with a hole: RUN-51 (#327) leaves `${string}` SQL unparsed
			const jsonAll = await db.query(
				`select json_group_array(title) as j, json_group_object(coalesce(title, 'x'), id) as o from posts`,
			)
			const jsonGrouped = await db.query(
				`select json_group_array(title) as j, json_group_object(coalesce(title, 'x'), id) as o from posts group by user_id`,
			)
			const jsonKeys = ["j", "o"] as const
			expectType<NonNullKeys<(typeof jsonAll)[number]>>(toBe<(typeof jsonKeys)[number]>())
			expectType<NonNullKeys<(typeof jsonGrouped)[number]>>(toBe<(typeof jsonKeys)[number]>())
			assertNoNull(jsonAll, jsonKeys, "json")
			assertNoNull(jsonGrouped, jsonKeys, "json group by user_id")

			const sqlt81 = await db.query(
				`select user_id, sum(id) as s, avg(id) as a, min(id) as lo, max(id) as hi, group_concat(id) as g, string_agg(id, ',') as t from posts group by user_id`,
			)
			const sqlt81Keys = ["user_id", "s", "a", "lo", "hi", "g", "t"] as const
			expectType<NonNullKeys<(typeof sqlt81)[number]>>(toBe<(typeof sqlt81Keys)[number]>())
			assertNoNull(sqlt81, sqlt81Keys, "sqlt81")
		})
	}
})
