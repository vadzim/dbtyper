import assert from "node:assert/strict"
import { describe, it } from "node:test"
import postgres from "postgres"

import { postgresSqlDriver } from "../../src/postgres/index.ts"
import { pgInferOptions } from "../test-utils/pg-client-options.ts"

describe("postgresSqlDriver", () => {
	it("PGT-39: never changes the parsers of the user's postgres client", () => {
		const parsers: Record<number, unknown> = {}
		const sql = Object.assign(() => undefined, { options: { parsers } }) as unknown as ReturnType<typeof postgres>
		postgresSqlDriver({ sql })
		postgresSqlDriver({ sql, bigint: true })
		assert.deepEqual(parsers, {})
	})
})

describe("PGT-39 (#359)", () => {
	it("PGT-39: a real postgres client keeps its options.parsers and options.types after the driver is built", () => {
		// `postgres()` connects lazily: no server is needed.
		const sql = postgres("postgres://skipped@127.0.0.1:1/skipped", { max: 1, ...pgInferOptions })
		const parsers = { ...sql.options.parsers }
		const types = Object.keys(sql.options.types)
		postgresSqlDriver({ sql })
		postgresSqlDriver({ sql, bigint: true, pageSize: 10 })
		assert.deepEqual({ ...sql.options.parsers }, parsers)
		assert.deepEqual(Object.keys(sql.options.types), types)
	})
})

describe("postgresSqlDriver positional params", () => {
	async function sent(text: string, params: unknown[]): Promise<{ text: string; values: readonly unknown[] }> {
		let seen: { text: string; values: readonly unknown[] } | undefined
		const sql = Object.assign((): undefined => undefined, {
			unsafe: (t: string, v: readonly unknown[]) => {
				seen = { text: t, values: v }
				return Promise.resolve([])
			},
			options: { parsers: {} },
		}) as unknown as ReturnType<typeof postgres>
		await postgresSqlDriver({ sql }).query(text, params)
		assert.ok(seen)
		return seen
	}

	it("PARAM-15: a $1 query with '?' in a string or comment keeps its values", async () => {
		const r = await sent(`select '?' as q, "a?b" from t where id = $1 -- why?\n/* ? */`, [7])
		assert.deepEqual(r.values, [7])
		assert.match(r.text, /\$1/)
	})

	it("PARAM-15: ? is a jsonb operator and is sent unchanged", async () => {
		const r = await sent(`select 1 from t where data ? 'k' and id = $1`, [5])
		assert.equal(r.text, `select 1 from t where data ? 'k' and id = $1`)
		assert.deepEqual(r.values, [5])
	})
})
