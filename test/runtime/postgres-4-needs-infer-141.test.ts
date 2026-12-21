// Regression for #141 (PGT-36 behaviour): a `postgres` 4 client created without `infer: true` is rejected when the
// driver is created. The client is a stub with the one field the driver reads, so no server and no `postgres` major is needed.
import assert from "node:assert/strict"
import { describe, it } from "node:test"

import { postgresSqlDriver } from "../../src/postgres/index.ts"

type Client = Parameters<typeof postgresSqlDriver>[0]["sql"]
const clientWith = (options: object | undefined) => ({ options }) as unknown as Client

describe("regression for #141: postgres 4 client without infer", () => {
	it("throws at creation and the message names `infer: true`", () => {
		assert.throws(() => postgresSqlDriver({ sql: clientWith({ infer: false }) }), /infer: true/)
	})
	it("a 4 client with `infer: true` and a 3 client (no `infer` option) give a driver", () => {
		assert.ok(postgresSqlDriver({ sql: clientWith({ infer: true }) }))
		assert.ok(postgresSqlDriver({ sql: clientWith({}) }))
	})
})
