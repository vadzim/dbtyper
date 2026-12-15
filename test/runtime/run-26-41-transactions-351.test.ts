// #351: RUN-26…RUN-32 on SQLite (verification/runtime.md): a real file database through both drivers, better-sqlite3 and
// node:sqlite. RUN-34…RUN-39 are in the -lock file, PostgreSQL and the spy-driver Checks in the siblings.
import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { setTimeout } from "node:timers/promises"

import { type Queryable, type Transaction } from "../../src/index.ts"
import { countOf, drivers, fresh, ins, names } from "../test-utils/sqlite-tx-fixture.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

for (const [driverName, open] of drivers) {
	describe(`${driverName}`, () => {
		it("RUN-26: db.transaction(fn) resolves to fn's value, typed, and the row is there", async () => {
			const { db, close } = await fresh(open)
			const n = await db.transaction(async tx => {
				await tx.query("insert into users (name) values ('a');")
				return 7
			})
			expectType<typeof n>(toBe<number>())
			assert.equal(n, 7)
			assert.deepEqual(await names(db), ["a"])
			close()
		})
		it("RUN-26: fn may return a plain value, and db.transaction(options, fn) works", async () => {
			const { db, close } = await fresh(open)
			assert.equal(await db.transaction(() => "plain"), "plain")
			assert.equal(await db.transaction({ mode: "deferred" }, async () => "opt"), "opt")
			assert.equal(await db.transaction({}, tx => tx.query(ins("b")).then(() => 3)), 3)
			assert.deepEqual(await names(db), ["b"])
			close()
		})
		it("RUN-26: transaction returns a promise", async () => {
			const { db, close } = await fresh(open)
			const p = db.transaction(() => 1)
			assert.ok(p instanceof Promise)
			await p
			close()
		})

		it("RUN-28: a function taking Queryable runs on db and on tx unchanged", async () => {
			const { db, close } = await fresh(open)
			async function add(q: Queryable<typeof db>) {
				return q.query("insert into users (name) values ('a') returning id;")
			}
			assert.deepEqual(
				(await add(db)).map(r => ({ ...r })),
				[{ id: 1 }],
			)
			const viaTx = await db.transaction(tx => add(tx))
			assert.deepEqual(
				viaTx.map(r => ({ ...r })),
				[{ id: 2 }],
			)
			let saved: Transaction<typeof db> | undefined
			await db.transaction(async tx => {
				saved = tx
			})
			assert.ok(saved !== undefined)
			close()
		})

		it("RUN-29: the row is visible on another connection when transaction resolves, not before", async () => {
			const { db, other, close } = await fresh(open)
			let during: number | undefined
			await db.transaction(async tx => {
				await tx.query(ins("a"))
				during = countOf(other)
			})
			assert.equal(during, 0)
			assert.equal(countOf(other), 1)
			close()
		})

		it("RUN-30: a throwing fn rolls back and transaction rejects with that same error", async () => {
			const { db, close } = await fresh(open)
			const e = new Error("boom")
			await assert.rejects(
				db.transaction(async tx => {
					await tx.query(ins("a"))
					throw e
				}),
				err => err === e,
			)
			assert.deepEqual(await names(db), [])
			close()
		})
		it("RUN-30: a rejected non-Error value comes back as it is", async () => {
			const { db, close } = await fresh(open)
			const e = { code: 42 }
			await assert.rejects(
				db.transaction(async () => Promise.reject(e)),
				err => err === e,
			)
			close()
		})
		it("RUN-30: a failing ROLLBACK still rejects with fn's error", async () => {
			const { db, close } = await fresh(open, true)
			const e = new Error("fn failed")
			await assert.rejects(
				db.transaction(async tx => {
					await tx.query(ins("a"))
					throw e
				}),
				err => err === e,
			)
			close()
		})

		it("RUN-31: a failed nested transaction rolls back its work, tx goes on, A and C stay", async () => {
			const { db, close } = await fresh(open)
			const e = new Error("inner")
			await db.transaction(async tx => {
				await tx.query(ins("A"))
				await tx
					.transaction(async t2 => {
						await t2.query(ins("B"))
						throw e
					})
					.catch(() => {})
				await tx.query(ins("C"))
			})
			assert.deepEqual(await names(db), ["A", "C"])
			close()
		})
		it("RUN-31: the nested call rejects with the error; a released savepoint commits with the outer one", async () => {
			const { db, close } = await fresh(open)
			const e = new Error("inner")
			await db.transaction(async tx => {
				await assert.rejects(
					tx.transaction(async () => {
						throw e
					}),
					err => err === e,
				)
				const v = await tx.transaction(async t2 => {
					await t2.query(ins("X"))
					return t2.transaction(async t3 => {
						await t3.query(ins("Y"))
						return "deep"
					})
				})
				assert.equal(v, "deep")
			})
			assert.deepEqual(await names(db), ["X", "Y"])
			await assert.rejects(
				db.transaction(async tx => {
					await tx.transaction(async t2 => t2.query(ins("Z")))
					throw e
				}),
				err => err === e,
			)
			assert.deepEqual(await names(db), ["X", "Y"])
			close()
		})

		it("RUN-32: concurrent calls on one tx all resolve, in call order", async () => {
			const { db, close } = await fresh(open)
			await db.transaction(async tx => {
				const [r1, r2] = await Promise.all([tx.query("select 1 as a;"), tx.query("select 2 as b;")])
				assert.deepEqual(
					r1.map(r => ({ ...r })),
					[{ a: 1 }],
				)
				assert.deepEqual(
					r2.map(r => ({ ...r })),
					[{ b: 2 }],
				)
				await Promise.all([tx.query(ins("1")), tx.query(ins("2")), tx.query(ins("3"))])
				assert.deepEqual(await names(tx), ["1", "2", "3"])
			})
			close()
		})
		it("RUN-32: a call on tx waits for an open nested transaction and does not see its rolled-back row", async () => {
			const { db, close } = await fresh(open)
			await db.transaction(async tx => {
				const inner = async (t2: typeof tx) => {
					await t2.query(ins("gone"))
					await setTimeout(20)
					throw new Error("inner")
				}
				const [settled, rows] = await Promise.all([
					tx.transaction(inner).then(
						() => "ok",
						() => "rejected",
					),
					tx.query("select name from users;"),
				])
				assert.equal(settled, "rejected")
				assert.deepEqual(rows, [])
			})
			close()
		})
		it("RUN-32: a second tx.transaction waits for the first", async () => {
			const { db, close } = await fresh(open)
			const order: string[] = []
			await db.transaction(async tx => {
				await Promise.all([
					tx.transaction(async t2 => {
						await setTimeout(20)
						await t2.query(ins("first"))
						order.push("first")
					}),
					tx.transaction(async t2 => {
						await t2.query(ins("second"))
						order.push("second")
					}),
				])
			})
			assert.deepEqual(order, ["first", "second"])
			assert.deepEqual(await names(db), ["first", "second"])
			close()
		})
	})
}
