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
import * as search from "./migration-modules/003.do.search.js"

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
			.applyUntyped(search.generateSql(), { effect: search.effect(), name: "003" })
			.database()
		const _rows = await db.query("select title from post_search")
		expectType<typeof _rows>(toBe<{ title: string | null }[]>())
		assert.deepEqual(db.migrations, [{ source: search.generateSql(), path: "003" }])
	})

	it("Check RUN-44: with DBTYPER_TEST_MIGRATIONS set, the same module as a .ts file throws", async () => {
		if (!process.env.DBTYPER_TEST_MIGRATIONS) {
			return
		}
		const ts = await import("./migration-modules/003.do.search-in-ts.ts")
		assert.throws(() => ts.generateSql(), /should be called from a JavaScript file/)
		assert.throws(() => ts.effect(), /should be called from a JavaScript file/)
	})
})

describe("SCHEMA-33, SCHEMA-34, SCHEMA-38 on a real SQLite", () => {
	it("Check SCHEMA-34: the runner runs the FTS5 SQL, the declared table is queried with its declared types", async () => {
		const sqlite = new DatabaseSync(":memory:")
		const chain = sqlMigrations({ driver: nodeSqliteDriver(sqlite) })
			.apply("create table t (id integer not null);")
			.applyUntyped("create trigger tr after insert on t begin select 1; end;")
			.applyUntyped(search.generateSql(), { effect: search.effect(), name: "003" })
			.apply("alter table t add column n integer;")
		const db = chain.database()
		for (const m of db.migrations) sqlite.exec(m.source)
		await db.query("insert into post_search (title, body) values (:title, :body)", { title: "a", body: "b" })
		await db.query("insert into t (id, n) values (1, null)")
		const titles = await db.query("select title from post_search")
		expectType<typeof titles>(toBe<{ title: string | null }[]>())
		assert.deepEqual(
			titles.map(r => ({ ...r })),
			[{ title: "a" }],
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
