// RUN-42, RUN-43, RUN-44, SCHEMA-33, SCHEMA-34, SCHEMA-36, SCHEMA-38 (#222): the untyped migration step at runtime: no
// SQL is run while the chain is built, `migrations` lists the untyped SQL unchanged and never the effect, and on a real
// SQLite the runner's SQL plus the declared effect give rows of the declared type.
import assert from "node:assert/strict"
import { DatabaseSync } from "node:sqlite"
import { describe, it } from "node:test"

import { createDriver, sqlMigrations } from "../../src/core/sql-database.ts"
import { nodeSqliteDriver } from "../../src/sqlite/index.ts"
import type { MockDriverConfig } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"
import * as spots from "./migration-modules/003.do.spots.js"

function spy() {
	const calls: string[] = []
	const driver = createDriver<MockDriverConfig>({
		query: async (sql: string) => {
			calls.push(sql)
			return []
		},
	})
	return { calls, driver }
}

describe("RUN-42 … RUN-44 untyped migration steps", () => {
	it("Check RUN-42: building a chain with applyUntyped and declare steps never calls the driver", () => {
		const { calls, driver } = spy()
		sqlMigrations({ driver })
			.applyUntyped("do $$ begin perform 1; end $$;")
			.declare("create table t (id int);")
			.apply("alter table t add column n int;")
			.applyUntyped("grant select on t to app;", { name: "005" })
			.database()
		assert.deepEqual(calls, [])
	})

	it("Check RUN-43: migrations list the untyped SQL unchanged in chain order, never an effect or a declare", () => {
		const a = "create table t (id int not null);"
		const b = "create table events (id bigint not null) partition by range (id);"
		const c = "  grant  select on t to app;  "
		const e = "create table events (id bigint not null);"
		const d = "create table ext (id int);"
		const db = sqlMigrations({ driver: spy().driver })
			.apply(a, "001")
			.applyUntyped(b, { name: "002", effect: e })
			.declare(d)
			.applyUntyped(c)
			.database()
		assert.deepEqual(db.migrations, [
			{ source: a, path: "001" },
			{ source: b, path: "002" },
			{ source: c, path: "" },
		])
	})

	it("Check SCHEMA-36: a chain that starts with declare lists only the migrations after it", () => {
		const db = sqlMigrations({ driver: spy().driver })
			.declare("create table users (id integer not null, email text not null);")
			.apply("alter table users add column name text;")
			.database()
		assert.deepEqual(db.migrations, [{ source: "alter table users add column name text;", path: "" }])
	})

	it("Check SCHEMA-34: building and querying the chain never sends the effect text to the driver", async () => {
		const { calls, driver } = spy()
		const effect = "create table post_search (title text, body text);"
		const db = sqlMigrations({ driver })
			.applyUntyped("create table post_search (title text, body text) partition by range (title);", { effect })
			.database()
		await db.query("select title from post_search")
		assert.deepEqual(calls, ["select title from post_search"])
		assert.ok(db.migrations.every(m => m.source !== effect))
	})

	it("Check RUN-44: an untyped migration module feeds applyUntyped; its effect types the table", async () => {
		const db = sqlMigrations({ driver: spy().driver })
			.applyUntyped(spots.generateSql(), { effect: spots.effect(), name: "003" })
			.database()
		const _rows = await db.query("select min_x from spots")
		expectType<typeof _rows>(toBe<{ min_x: number | null }[]>())
		assert.deepEqual(db.migrations, [{ source: spots.generateSql(), path: "003" }])
	})

	it("Check RUN-44, RUN-4: the same module as a .ts file gives the same SQL and effect", async () => {
		const ts = await import("./migration-modules/003.do.spots-in-ts.ts")
		assert.equal(ts.generateSql(), spots.generateSql())
		assert.equal(ts.effect(), spots.effect())
		const db = sqlMigrations({ driver: spy().driver })
			.applyUntyped(ts.generateSql(), { effect: ts.effect(), name: "003" })
			.database()
		const _rows = await db.query("select min_x from spots")
		expectType<typeof _rows>(toBe<{ min_x: number | null }[]>())
	})
})

describe("SCHEMA-33, SCHEMA-34, SCHEMA-38 on a real SQLite", () => {
	it("Check SCHEMA-34: the runner runs the R-Tree SQL, the declared table is queried with its declared types", async () => {
		const sqlite = new DatabaseSync(":memory:")
		const chain = sqlMigrations({ driver: nodeSqliteDriver(sqlite) })
			.apply("create table t (id integer not null);")
			.applyUntyped("create trigger tr after insert on t begin select 1; end;")
			.applyUntyped(spots.generateSql(), { effect: spots.effect(), name: "003" })
			.apply("alter table t add column n integer;")
		const db = chain.database()
		for (const m of db.migrations) sqlite.exec(m.source)
		await db.query("insert into spots (id, min_x, max_x) values (:id, :lo, :hi)", { id: 1, lo: 1.5, hi: 2.5 })
		await db.query("insert into t (id, n) values (1, null)")
		const spotRows = await db.query("select min_x from spots")
		expectType<typeof spotRows>(toBe<{ min_x: number | null }[]>())
		assert.deepEqual(
			spotRows.map(r => ({ ...r })),
			[{ min_x: 1.5 }],
		)
		const rows = await db.query("select id, n from t")
		expectType<typeof rows>(toBe<{ id: number; n: number | null }[]>())
		assert.deepEqual(
			rows.map(r => ({ ...r })),
			[{ id: 1, n: null }],
		)
		sqlite.close()
	})

	it("Check SCHEMA-38: a declared table with a key and a default inserts like an applied one", async () => {
		const u = "create table u (id integer primary key, name text not null, created text default 'now');"
		const sqlite = new DatabaseSync(":memory:")
		const db = sqlMigrations({ driver: nodeSqliteDriver(sqlite) })
			.applyUntyped(u, { effect: u })
			.database()
		for (const m of db.migrations) sqlite.exec(m.source)
		await db.query("insert into u (name) values ('a')")
		const rows = await db.query("select * from u")
		expectType<typeof rows>(toBe<{ id: number; name: string; created: string | null }[]>())
		assert.deepEqual(
			rows.map(r => ({ ...r })),
			[{ id: 1, name: "a", created: "now" }],
		)
		assert.deepEqual(Object.keys(rows[0]!), ["id", "name", "created"])
		sqlite.close()
	})
})
