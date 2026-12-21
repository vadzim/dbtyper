// #351: the Checks of RUN-26…RUN-41 that need a spy driver: a `createDriver` driver with `transaction` (RUN-40), tx of
// withSchema (RUN-27), the PostgreSQL dialect without a server (RUN-37, RUN-38).
import assert from "node:assert/strict"
import { describe, it } from "node:test"

import { createDriver, sqlMigrations, type SqlDriver } from "../../src/index.ts"
import { type PostgresDriver } from "../../src/postgres/index.ts"

const ddl = `create schema if not exists "$schema"; create table "$schema".checkpoints (id integer not null, note text);`
const S = `select id from "$schema".checkpoints` as const
const ENDED = "dbtyper: the transaction has already ended"
const INSIDE = "dbtyper: the database was used inside its own transaction; use the transaction object instead"

/** A driver that logs every call; `db:` entries come from the driver itself, `tx:` from the driver of a transaction. */
function spy(options: { withTransaction?: boolean } = {}) {
	const log: string[] = []
	const seenOptions: unknown[] = []
	const make = (who: "db" | "tx", depth: number): SqlDriver<PostgresDriver> =>
		createDriver<PostgresDriver>({
			query: async (text, params) => {
				log.push(`${who}:${text}${params === undefined ? "" : ` ${JSON.stringify(params)}`}`)
				return []
			},
			...(options.withTransaction === false
				? {}
				: {
						transaction: async (txOptions, fn) => {
							seenOptions.push(txOptions)
							log.push(depth === 0 ? "begin" : "savepoint")
							try {
								const result = await fn(make("tx", depth + 1))
								log.push(depth === 0 ? "commit" : "release")
								return result
							} catch (err) {
								log.push(depth === 0 ? "rollback" : "rollback to")
								throw err
							}
						},
					}),
		})
	return {
		log,
		seenOptions,
		db: sqlMigrations({ driver: make("db", 0) })
			.apply(ddl)
			.database(),
	}
}

describe("RUN-27 tx of withSchema", () => {
	it("RUN-27: the txDriver receives the replaced placeholder, also in a nested transaction", async () => {
		const { log, db } = spy()
		await db.withSchema("t").transaction(async tx => {
			await tx.query(S)
			await tx.transaction(t2 => t2.query(S))
		})
		assert.deepEqual(
			log.filter(l => l.includes("select")),
			[`tx:select id from "t".checkpoints`, `tx:select id from "t".checkpoints`],
		)
	})
	it("RUN-27: stream, queryUntyped and streamUntyped of tx replace it too; nothing goes to the db driver", async () => {
		const { log, db } = spy()
		await db.withSchema("t").transaction(async tx => {
			await Array.fromAsync(await tx.stream(S))
			await tx.queryUntyped(S)
			await Array.fromAsync(await tx.streamUntyped(S))
		})
		assert.deepEqual(
			log.filter(l => l.includes("select")),
			Array(3).fill(`tx:select id from "t".checkpoints`),
		)
	})
})

describe("RUN-30 with a custom driver", () => {
	it("RUN-30: db.transaction rejects with exactly the error fn threw", async () => {
		const { log, db } = spy()
		const e = new Error("boom")
		await assert.rejects(
			db.transaction(async tx => {
				await tx.query("select 1 as x;")
				throw e
			}),
			err => err === e,
		)
		assert.deepEqual(log.slice(-1), ["rollback"])
	})
})

describe("RUN-37 and RUN-38 on the PostgreSQL dialect", () => {
	it("RUN-37: db.query inside fn rejects with the 'used inside its own transaction' error, nothing is sent", async () => {
		const { log, db } = spy()
		await assert.rejects(
			db.transaction(async () => db.query("select 1 as x;")),
			err => err instanceof Error && err.message === INSIDE,
		)
		assert.deepEqual(log, ["begin", "rollback"])
	})
	it("RUN-37: an outer tx used inside a nested callback rejects the same way and nothing is sent for it", async () => {
		const { log, db } = spy()
		await assert.rejects(
			db.transaction(async tx => {
				await tx.transaction(async () => tx.query("select 1 as x;"))
			}),
			err => err instanceof Error && err.message === INSIDE,
		)
		assert.deepEqual(log, ["begin", "savepoint", "rollback to", "rollback"])
	})
	it("RUN-38: a tx used after fn settled rejects with 'already ended'; the driver received nothing", async () => {
		const { log, db } = spy()
		let saved: Parameters<Parameters<typeof db.transaction>[1]>[0] | undefined
		await db.transaction(async tx => {
			saved = tx
		})
		const before = log.length
		await assert.rejects(
			saved?.query("select 1 as x;") ?? Promise.reject(new Error("not saved")),
			err => err instanceof Error && err.message === ENDED,
		)
		assert.equal(log.length, before)
	})
})

describe("RUN-40 a createDriver driver with transaction", () => {
	it("RUN-40: db.transaction(fn) calls the driver's transaction once and fn's queries reach its txDriver", async () => {
		const { log, db } = spy()
		const v = await db.transaction(async tx => {
			await tx.query("select 1 as x;")
			await tx.queryUntyped("select 2 as y;")
			return "done"
		})
		assert.equal(v, "done")
		assert.deepEqual(log, ["begin", "tx:select 1 as x;", "tx:select 2 as y;", "commit"])
	})
	it("RUN-40: the options reach the driver; a nested tx.transaction is txDriver.transaction(undefined, fn)", async () => {
		const { seenOptions, log, db } = spy()
		await db.transaction({ isolation: "serializable", readOnly: true }, async tx => {
			await tx.transaction(async t2 => {
				await t2.query("select 1 as x;")
			})
		})
		assert.deepEqual(seenOptions[0], { isolation: "serializable", readOnly: true })
		assert.equal(seenOptions[1], undefined)
		assert.deepEqual(log, ["begin", "savepoint", "tx:select 1 as x;", "release", "commit"])
	})
	it("RUN-40: db.transaction(fn) passes options undefined to the driver; db.transaction(options, fn) passes that same object", async () => {
		const plain = spy()
		await plain.db.transaction(async () => {})
		assert.equal(plain.seenOptions.length, 1)
		assert.equal(plain.seenOptions[0], undefined)
		const withOptions = spy()
		const options = { isolation: "serializable" } as const
		await withOptions.db.transaction(options, async () => {})
		assert.equal(withOptions.seenOptions[0], options)
	})
	it("RUN-40: a driver without transaction: db.transaction rejects with 'does not support transactions', fn not called", async () => {
		const { log, db } = spy({ withTransaction: false })
		let called = false
		await assert.rejects(
			db.transaction(async () => {
				called = true
			}),
			err => err instanceof Error && err.message === "dbtyper: this driver does not support transactions",
		)
		assert.equal(called, false)
		assert.deepEqual(log, [])
	})
})
