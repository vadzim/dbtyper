// Smoke test of the built package (dist/), run by plain `node` on the oldest supported Node (SQLT-1, TEST-9, #348):
// import the entry points and run one query through each SQLite driver.
import assert from "node:assert/strict"
import { DatabaseSync } from "node:sqlite"

import BetterSqlite3 from "better-sqlite3"
import { sqlMigrations } from "dbtyper"
import { betterSqlite3Driver, nodeSqliteDriver } from "dbtyper/sqlite"

const sql = "create table users (id integer primary key, name text not null)"

for (const [label, db, driver] of [
	["node:sqlite", new DatabaseSync(":memory:"), db => nodeSqliteDriver(db)],
	["better-sqlite3", new BetterSqlite3(":memory:"), db => betterSqlite3Driver(db)],
]) {
	db.exec(sql)
	const app = await sqlMigrations({ driver: driver(db) })
		.apply(sql)
		.database()
	await app.query("insert into users (name) values (?)", ["ann"])
	const rows = await app.query("select id, name from users")
	assert.equal(JSON.stringify(rows), '[{"id":1,"name":"ann"}]', label)
	console.log(`${label} ok on Node ${process.version}`)
	db.close()
}
