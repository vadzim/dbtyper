// #351 review findings (not spec Checks): SQLite rolling a transaction back by itself, two drivers on one handle, a
// database stream read across a transaction, a detached nested transaction, and the sync methods during a transaction.
import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { setTimeout } from "node:timers/promises"

import { DatabaseSync } from "node:sqlite"
import BetterSqlite3Database from "better-sqlite3"

import { sqlMigrations } from "../../src/index.ts"
import { betterSqlite3Driver, nodeSqliteDriver } from "../../src/sqlite/index.ts"
import { ddl, drivers, fresh, INSIDE, ins, names } from "../test-utils/sqlite-tx-fixture.ts"

const BetterSqlite3 = BetterSqlite3Database as unknown as new (path: string) => {
	exec(sql: string): void
	close(): void
	prepare(sql: string): unknown
}
const isInside = (err: unknown) => err instanceof Error && err.message === INSIDE

for (const [driverName, open] of drivers) {
	describe(`${driverName}`, () => {
		it("INSERT OR ROLLBACK in a savepoint rolls back the whole transaction: nothing after it runs or is kept", async () => {
			const { db, close } = await fresh(open)
			await db.query(ins("pre"))
			const e = new Error("outer")
			await assert.rejects(
				db.transaction(async tx => {
					await tx.query(ins("a"))
					await tx
						.transaction(t2 =>
							t2.queryUntyped("insert or rollback into users (id, name) values (1, 'dup');"),
						)
						.catch(() => {})
					await tx.query(ins("after"))
					throw e
				}),
				err => err !== e && err instanceof Error,
			)
			assert.deepEqual(await names(db), ["pre"])
			close()
		})
		it("a transaction SQLite rolled back by itself does not commit what came after", async () => {
			const { db, close } = await fresh(open)
			await db.query(ins("pre"))
			await assert.rejects(
				db.transaction(async tx => {
					await tx.queryUntyped("insert or rollback into users (id, name) values (1, 'dup');").catch(() => {})
					await tx.query(ins("after"))
				}),
				/rolled the transaction back/,
			)
			assert.deepEqual(await names(db), ["pre"])
			close()
		})

		it("a database stream made before a transaction and read inside its callback rejects, it does not wait", async () => {
			const { db, close } = await fresh(open)
			await db.query(ins("pre"))
			const s = await db.streamUntyped("select name from users;")
			await assert.rejects(
				db.transaction(async tx => {
					await tx.query(ins("uncommitted"))
					return Array.fromAsync(s)
				}),
				isInside,
			)
			assert.deepEqual(await names(db), ["pre"])
			close()
		})
		it("a database stream read from outside while a transaction is open waits and sees the committed rows", async () => {
			const { db, close } = await fresh(open)
			const s = await db.streamUntyped("select name from users;")
			const t = db.transaction(async tx => {
				await tx.query(ins("a"))
				await setTimeout(30)
			})
			await setTimeout(5)
			const rows = await Array.fromAsync(s)
			await t
			assert.deepEqual(
				rows.map(r => r["name"]),
				["a"],
			)
			close()
		})

		it("a nested transaction left running after the outer callback settled: a call on db rejects, nothing hangs", async () => {
			const { db, close } = await fresh(open)
			let nested: Promise<unknown> | undefined
			await db.transaction(async tx => {
				nested = tx.transaction(async () => {
					await setTimeout(10)
					await db.query("select 1 as x;")
				})
				nested.catch(() => {})
			})
			await assert.rejects(nested ?? Promise.resolve(), isInside)
			assert.deepEqual(await names(db), [])
			close()
		})

		it("querySync inside the callback throws the RUN-37 error; from outside during a transaction it throws", async () => {
			const { db, close } = await fresh(open)
			await assert.rejects(
				db.transaction(async () => db.querySync("select 1 as x;")),
				isInside,
			)
			const t = db.transaction(async () => setTimeout(20))
			await setTimeout(5)
			assert.throws(() => db.querySync("select 1 as x;"), /cannot wait for the open transaction/)
			await t
			assert.equal(db.querySync("select 1 as x;").length, 1)
			close()
		})
	})
}

describe("two drivers on one SQLite handle", () => {
	for (const name of ["better-sqlite3", "node:sqlite"] as const) {
		it(`${name}: the other database inside the callback rejects with the RUN-37 error instead of waiting`, async () => {
			const shared = name === "node:sqlite" ? new DatabaseSync(":memory:") : new BetterSqlite3(":memory:")
			const driverOf = name === "node:sqlite" ? nodeSqliteDriver : betterSqlite3Driver
			const one = sqlMigrations({ driver: driverOf(shared) })
				.apply(ddl)
				.database()
			const two = sqlMigrations({ driver: driverOf(shared) })
				.apply(ddl)
				.database()
			shared.exec(ddl)
			await assert.rejects(
				one.transaction(async () => two.queryUntyped("select 1 as x;")),
				isInside,
			)
			assert.deepEqual(await two.queryUntyped("select count(*) as n from users;").then(r => r.length), 1)
			shared.close()
		})
	}
})
