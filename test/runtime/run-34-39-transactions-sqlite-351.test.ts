// #351: RUN-34…RUN-39 on SQLite: the BEGIN modes, async callbacks, the one connection, and misuse of db or an ended tx.
import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { setTimeout } from "node:timers/promises"

import { type Transaction } from "../../src/index.ts"
import { ENDED, INSIDE, countOf, drivers, fresh, ins, names } from "../test-utils/sqlite-tx-fixture.ts"

for (const [driverName, open] of drivers) {
	describe(`${driverName}`, () => {
		it("RUN-34: mode immediate takes the write lock at once (BEGIN IMMEDIATE), the default does not", async () => {
			const { db, other, close } = await fresh(open)
			await db.transaction({ mode: "immediate" }, async () => {
				assert.throws(() => other.exec("begin immediate"), /locked|busy/i)
			})
			await db.transaction(async () => {
				other.exec("begin immediate")
				other.exec("rollback")
			})
			await db.transaction({ mode: "deferred" }, async () => {
				other.exec("begin immediate")
				other.exec("rollback")
			})
			close()
		})
		it("RUN-34: mode exclusive (BEGIN EXCLUSIVE) keeps readers of another connection out", async () => {
			const { db, other, close } = await fresh(open)
			await db.transaction({ mode: "exclusive" }, async () => {
				assert.throws(() => other.prepare("select count(*) as n from users").all(), /locked|busy/i)
			})
			assert.equal(countOf(other), 0)
			close()
		})

		it("RUN-35: an async fn that awaits a timer and throws is rolled back", async () => {
			const { db, close } = await fresh(open)
			const e = new Error("late")
			await assert.rejects(
				db.transaction(async tx => {
					await tx.query(ins("a"))
					await setTimeout(10)
					throw e
				}),
				err => err === e,
			)
			assert.deepEqual(await names(db), [])
			close()
		})
		it("RUN-35: an async fn that awaits a timer and returns is committed", async () => {
			const { db, other, close } = await fresh(open)
			await db.transaction(async tx => {
				await tx.query(ins("a"))
				await setTimeout(10)
				await tx.query(ins("b"))
			})
			assert.equal(countOf(other), 2)
			close()
		})
		it("RUN-35: BEGIN IMMEDIATE against a held write lock rejects with SQLITE_BUSY and fn is not called", async () => {
			const { db, other, close } = await fresh(open)
			other.exec("begin immediate")
			let called = false
			await assert.rejects(
				db.transaction({ mode: "immediate" }, async () => {
					called = true
				}),
				err =>
					err instanceof Error &&
					/SQLITE_BUSY|database is locked/.test(`${err.message} ${String(Reflect.get(err, "code"))}`),
			)
			assert.equal(called, false)
			other.exec("rollback")
			assert.equal(await db.transaction(async () => "free again"), "free again")
			close()
		})

		it("RUN-36: a db.query started outside waits for the commit and counts the row", async () => {
			const { db, close } = await fresh(open)
			const order: string[] = []
			const t = db
				.transaction(async tx => {
					await tx.query(ins("a"))
					await setTimeout(50)
				})
				.then(() => order.push("commit"))
			await setTimeout(10)
			const q = db.query("select count(*) as n from users;").then(rows => {
				order.push("query")
				return rows
			})
			const rows = await q
			await t
			assert.deepEqual(order, ["commit", "query"])
			assert.deepEqual(
				rows.map(r => ({ ...r })),
				[{ n: 1 }],
			)
			close()
		})
		it("RUN-36: db.querySync / db.streamSync outside an open transaction throw and run nothing; after it ends they work", async () => {
			const { db, close } = await fresh(open)
			const t = db.transaction(async tx => {
				await tx.query(ins("a"))
				await setTimeout(50)
			})
			await setTimeout(10)
			const cannotWait = (e: unknown) =>
				e instanceof Error && /cannot wait for the open transaction/.test(e.message)
			assert.throws(() => db.querySync("select count(*) as n from users;"), cannotWait)
			assert.throws(() => [...db.streamSync("select count(*) as n from users;")], cannotWait)
			await t
			assert.deepEqual(
				db.querySync("select count(*) as n from users;").map(r => ({ ...r })),
				[{ n: 1 }],
			)
			assert.deepEqual(
				[...db.streamSync("select count(*) as n from users;")].map(r => ({ ...r })),
				[{ n: 1 }],
			)
			close()
		})
		it("RUN-36: another db.transaction started outside waits for the first one to end", async () => {
			const { db, close } = await fresh(open)
			const order: string[] = []
			const first = db.transaction(async tx => {
				await tx.query(ins("a"))
				await setTimeout(40)
				order.push("first")
			})
			await setTimeout(10)
			const second = db.transaction(async tx => {
				order.push("second")
				return names(tx)
			})
			assert.deepEqual(await second, ["a"])
			await first
			assert.deepEqual(order, ["first", "second"])
			close()
		})

		it("RUN-37: a call on db inside fn rejects with the 'used inside its own transaction' error and rolls back", async () => {
			const { db, close } = await fresh(open)
			await assert.rejects(
				db.transaction(async tx => {
					await tx.query(ins("a"))
					return db.query("select 1 as x;")
				}),
				err => err instanceof Error && err.message === INSIDE,
			)
			assert.deepEqual(await names(db), [])
			await assert.rejects(
				db.transaction(async () => db.query("select 1 as x;")),
				err => err instanceof Error && err.message === INSIDE,
			)
			await assert.rejects(
				db.transaction(async () => db.transaction(async () => 1)),
				err => err instanceof Error && err.message === INSIDE,
			)
			close()
		})
		it("RUN-37: an outer tx called inside a nested callback rejects the same way", async () => {
			const { db, close } = await fresh(open)
			await assert.rejects(
				db.transaction(async tx => {
					await tx.transaction(async () => tx.query("select 1 as x;"))
				}),
				err => err instanceof Error && err.message === INSIDE,
			)
			close()
		})
		it("RUN-37: after the failed call the connection is free (nothing was left waiting)", async () => {
			const { db, close } = await fresh(open)
			await db.transaction(async () => db.query("select 1 as x;")).catch(() => {})
			assert.deepEqual(
				(await db.query("select 1 as x;")).map(r => ({ ...r })),
				[{ x: 1 }],
			)
			close()
		})

		it("RUN-38: a call on a tx kept after fn settled rejects with 'already ended' and sends nothing", async () => {
			const { db, close } = await fresh(open)
			let saved: Transaction<typeof db> | undefined
			await db.transaction(async tx => {
				saved = tx
			})
			await assert.rejects(
				saved?.query(ins("late")) ?? Promise.reject(new Error("tx not saved")),
				err => err instanceof Error && err.message === ENDED,
			)
			assert.deepEqual(await names(db), [])
			close()
		})
		it("RUN-38: the same for every method, for a tx whose fn threw, and for nested transactions", async () => {
			const { db, close } = await fresh(open)
			const ended = (err: unknown) => err instanceof Error && err.message === ENDED
			let saved: Transaction<typeof db> | undefined
			let nested: Transaction<typeof db> | undefined
			await db
				.transaction(async tx => {
					saved = tx
					await tx.transaction(async t2 => {
						nested = t2
					})
					throw new Error("x")
				})
				.catch(() => {})
			assert.ok(saved !== undefined && nested !== undefined)
			await assert.rejects(saved.queryUntyped("select 1 as x;"), ended)
			await assert.rejects(async () => Array.fromAsync(await saved!.stream("select id from users;")), ended)
			await assert.rejects(async () => Array.fromAsync(await saved!.streamUntyped("select 1 as x;")), ended)
			await assert.rejects(
				saved.transaction(async () => 1),
				ended,
			)
			await assert.rejects(nested.query("select 1 as x;"), ended)
			close()
		})

		it("RUN-39: a stream returned out of fn rejects with the RUN-38 error and the transaction committed", async () => {
			const { db, close } = await fresh(open)
			await db.query(ins("seed"))
			const s = await db.transaction(async tx => {
				await tx.query(ins("in-tx"))
				const stream = await tx.stream("select id from users order by id;")
				for await (const _r of stream) break
				return stream
			})
			await assert.rejects(
				async () => Array.fromAsync(s),
				err => err instanceof Error && err.message === ENDED,
			)
			assert.deepEqual(await names(db), ["seed", "in-tx"])
			close()
		})
		it("RUN-39: a stream never read inside fn is closed when fn settles, also for streamUntyped", async () => {
			const { db, close } = await fresh(open)
			await db.query(ins("seed"))
			const [s1, s2] = await db.transaction(async tx => {
				return [
					await tx.stream("select id from users;"),
					await tx.streamUntyped("select id from users;"),
				] as const
			})
			await assert.rejects(
				async () => Array.fromAsync(s1),
				err => err instanceof Error && err.message === ENDED,
			)
			await assert.rejects(
				async () => Array.fromAsync(s2),
				err => err instanceof Error && err.message === ENDED,
			)
			close()
		})
		it("RUN-39: tx.stream reads inside the transaction, rows inserted earlier in it included", async () => {
			const { db, close } = await fresh(open)
			const ids = await db.transaction(async tx => {
				await tx.query(ins("a"))
				await tx.query(ins("b"))
				return (await Array.fromAsync(await tx.stream("select id from users order by id;"))).map(r => r.id)
			})
			assert.deepEqual(ids, [1, 2])
			close()
		})
	})
}
