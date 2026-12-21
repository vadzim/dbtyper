// #351: the PostgreSQL Checks of RUN-26…RUN-41 (RUN-29, RUN-31, RUN-33, RUN-36, RUN-37, RUN-39) against a real server
// (TEST-6, skipped without DBTYPER_PG_URL).
import assert from "node:assert/strict"
import { after, before, describe, it } from "node:test"
import { setTimeout } from "node:timers/promises"
import postgres from "postgres"

import { sqlMigrations, type Queryable, type Transaction } from "../../src/index.ts"
import { postgresSqlDriver } from "../../src/postgres/index.ts"
import { testEnv } from "../test-utils/test-env.ts"
import { pgInferOptions } from "../test-utils/pg-client-options.ts"

const url = testEnv.DBTYPER_PG_URL
const sql = postgres(url ?? "postgres://skipped@127.0.0.1:1/skipped", {
	max: 10,
	onnotice: () => {},
	...pgInferOptions,
})
const ENDED = "dbtyper: the transaction has already ended"
const INSIDE = "dbtyper: the database was used inside its own transaction; use the transaction object instead"

const ddl = `create table tx351_items (id integer primary key, v integer not null);`
const db = sqlMigrations({ driver: postgresSqlDriver({ sql }) })
	.apply(ddl)
	.database()
const ins = <I extends number, V extends number = 0>(id: I, v?: V) =>
	`insert into tx351_items (id, v) values (${id}, ${v ?? 0});` as const
const ids = async (q: Queryable<typeof db>) => (await q.query("select id from tx351_items order by id;")).map(r => r.id)
const sqlState = (err: unknown): unknown => (err instanceof Error ? (Reflect.get(err, "code") as unknown) : undefined)

describe("RUN-26…RUN-41 against a real PostgreSQL", { skip: url === undefined }, () => {
	before(async () => {
		await sql.unsafe(`drop table if exists tx351_items; ${ddl}`)
	})
	after(async () => {
		await sql.unsafe(`drop table if exists tx351_items`)
		await sql.end({ timeout: 5 })
	})
	const reset = () => sql.unsafe(`truncate tx351_items`)

	it("RUN-29: two concurrent serializable transactions on one row: one commits, the other rejects with 40001", async () => {
		await reset()
		await sql.unsafe(ins(1, 0))
		let bothRead!: () => void
		const read = new Promise<void>(resolve => (bothRead = resolve))
		let reads = 0
		let firstUpdated!: () => void
		const updated = new Promise<void>(resolve => (firstUpdated = resolve))
		const run = (first: boolean) =>
			db.transaction({ isolation: "serializable" }, async tx => {
				await tx.query("select v from tx351_items where id = 1;")
				if (++reads === 2) bothRead()
				await read
				if (!first) await updated
				const p = tx.queryUntyped(`update tx351_items set v = v + ${first ? 10 : 100} where id = 1;`)
				if (first) firstUpdated()
				await p
				await tx.query(ins(first ? 2 : 3))
			})
		const results = await Promise.allSettled([run(true), run(false)])
		const rejected = results.filter(r => r.status === "rejected")
		assert.equal(results.filter(r => r.status === "fulfilled").length, 1)
		assert.equal(rejected.length, 1)
		assert.equal(sqlState(rejected[0]?.reason), "40001")
		const rows = await sql.unsafe(`select id, v from tx351_items order by id`)
		assert.equal(rows.length, 2, "the writes of the failed transaction are absent")
		assert.ok(rows[1]?.id === 2 || rows[1]?.id === 3)
	})

	it("RUN-31: a failed statement caught outside a nested transaction leaves tx usable", async () => {
		await reset()
		await db.transaction(async tx => {
			await tx.query(ins(1))
			await tx
				.transaction(async t2 => {
					await t2.query("select 1/0 as x;")
				})
				.catch(() => {})
			await tx.query(ins(2))
		})
		assert.deepEqual(await ids(db), [1, 2])
	})
	it("RUN-31: the work of a failed nested transaction is rolled back, the outer one stays", async () => {
		await reset()
		await db.transaction(async tx => {
			await tx.query(ins(1))
			await tx
				.transaction(async t2 => {
					await t2.query(ins(2))
					throw new Error("inner")
				})
				.catch(() => {})
			await tx.query(ins(3))
		})
		assert.deepEqual(await ids(db), [1, 3])
	})

	it("RUN-32: Promise.all on one tx, and a call waits for a nested transaction that rolls back", async () => {
		await reset()
		await db.transaction(async tx => {
			const [a, b] = await Promise.all([tx.query("select 1 as a;"), tx.query("select 2 as b;")])
			assert.deepEqual([...a], [{ a: 1 }])
			assert.deepEqual([...b], [{ b: 2 }])
			const [, rows] = await Promise.all([
				tx
					.transaction(async t2 => {
						await t2.query(ins(9))
						await setTimeout(20)
						throw new Error("inner")
					})
					.catch(() => {}),
				tx.query("select id from tx351_items;"),
			])
			assert.deepEqual([...rows], [])
		})
	})

	it("RUN-33: repeatable read and read only reach the server, and an INSERT rejects with the read-only error", async () => {
		await reset()
		const rows = await db.transaction({ isolation: "repeatable read", readOnly: true }, tx =>
			tx.queryUntyped("show transaction_isolation;"),
		)
		assert.deepEqual(
			rows.map(r => ({ ...r })),
			[{ transaction_isolation: "repeatable read" }],
		)
		await assert.rejects(
			db.transaction({ isolation: "repeatable read", readOnly: true }, tx => tx.query(ins(1))),
			err => sqlState(err) === "25006",
		)
		assert.deepEqual(await ids(db), [])
	})
	it("RUN-33: an omitted field keeps the server's default; each isolation level is accepted", async () => {
		const [dflt] = await sql.unsafe(`show transaction_isolation`)
		const rows = await db.transaction({ readOnly: false }, tx => tx.queryUntyped("show transaction_isolation;"))
		assert.deepEqual({ ...rows[0] }, { ...dflt })
		for (const level of ["read committed", "repeatable read", "serializable"] as const) {
			const r = await db.transaction({ isolation: level }, tx => tx.queryUntyped("show transaction_isolation;"))
			assert.deepEqual({ ...r[0] }, { transaction_isolation: level })
		}
	})

	it("RUN-36: a db.query outside resolves before the commit and does not count the row", async () => {
		await reset()
		const order: string[] = []
		const t = db
			.transaction(async tx => {
				await tx.query(ins(1))
				await setTimeout(80)
			})
			.then(() => order.push("commit"))
		await setTimeout(30)
		const rows = await db.query("select count(*) as n from tx351_items;").then(r => {
			order.push("query")
			return r
		})
		await t
		assert.deepEqual(order, ["query", "commit"])
		assert.deepEqual(
			rows.map(r => ({ ...r })),
			[{ n: "0" }],
		)
	})

	it("RUN-37: a call on db inside fn rejects with the 'used inside its own transaction' error and rolls back", async () => {
		await reset()
		await assert.rejects(
			db.transaction(async tx => {
				await tx.query(ins(1))
				return db.query("select 1 as x;")
			}),
			err => err instanceof Error && err.message === INSIDE,
		)
		assert.deepEqual(await ids(db), [])
		await assert.rejects(
			db.transaction(async () => db.query("select 1 as x;")),
			err => err instanceof Error && err.message === INSIDE,
		)
		await assert.rejects(
			db.transaction(async tx => {
				await tx.transaction(async () => tx.query("select 1 as x;"))
			}),
			err => err instanceof Error && err.message === INSIDE,
		)
	})

	it("RUN-39: tx.stream sees rows inserted earlier in the same transaction", async () => {
		await reset()
		const seen = await db.transaction(async tx => {
			await tx.query(ins(1))
			await tx.query(ins(2))
			return (await Array.fromAsync(await tx.stream("select id from tx351_items order by id;"))).map(r => r.id)
		})
		assert.deepEqual(seen, [1, 2])
	})
	it("RUN-39: a stream returned out of fn rejects with the RUN-38 error, the transaction committed", async () => {
		await reset()
		const s = await db.transaction(async tx => {
			await tx.query(ins(1))
			const stream = await tx.stream("select id from tx351_items;")
			for await (const _r of stream) break
			return stream
		})
		await assert.rejects(
			async () => Array.fromAsync(s),
			err => err instanceof Error && err.message === ENDED,
		)
		assert.deepEqual(await ids(db), [1])
	})

	it("RUN-38: a tx kept after fn settled rejects with 'already ended'", async () => {
		let saved: Transaction<typeof db> | undefined
		await db.transaction(async tx => {
			saved = tx
		})
		await assert.rejects(
			saved?.query("select 1 as x;") ?? Promise.reject(new Error("not saved")),
			err => err instanceof Error && err.message === ENDED,
		)
	})
})
