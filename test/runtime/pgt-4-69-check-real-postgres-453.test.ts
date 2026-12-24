// PGT-4 and PGT-69 Checks (#453) against a real PostgreSQL (TEST-6): skipped unless DBTYPER_PG_URL is set,
// e.g. DBTYPER_PG_URL=postgres://postgres:pw@127.0.0.1:55435/postgres
import assert from "node:assert/strict"
import { describe, it } from "node:test"
import postgres from "postgres"

import { sqlMigrations } from "../../src/core/sql-database.ts"
import { postgresSqlDriver } from "../../src/postgres/index.ts"
import { pgInferOptions } from "../test-utils/pg-client-options.ts"
import { testEnv } from "../test-utils/test-env.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

const url = testEnv.DBTYPER_PG_URL
const dbUrl = url ?? "postgres://skipped@127.0.0.1:1/skipped"

describe("PGT-4 Check (real PostgreSQL)", { skip: url === undefined }, () => {
	// PGT-4: with `postgres(url, { types: { bigint: postgres.BigInt } })` and the driver created with `{ bigint: true }`,
	// `select count(*) as n, 1.5::numeric as m` is `{ n: bigint; m: string }[]` and the run-time values are a `bigint`
	// and a `string`; without `{ bigint: true }` `n` is `string`.
	it("PGT-4: { bigint: true } on a client that parses int8 to BigInt: n is a bigint, m a string; without it n is string", async () => {
		const sql = postgres(dbUrl, {
			max: 1,
			onnotice: () => {},
			...pgInferOptions,
			types: { bigint: postgres.BigInt },
		})
		try {
			const db = sqlMigrations({ driver: postgresSqlDriver({ sql, bigint: true }) })
				.apply(`create schema if not exists public;`)
				.database()
			const rows = await db.query(`select count(*) as n, 1.5::numeric as m`)
			expectType<typeof rows>(toBe<{ n: bigint; m: string }[]>())
			assert.equal(typeof rows[0]!.n, "bigint")
			assert.equal(typeof rows[0]!.m, "string")
		} finally {
			await sql.end({ timeout: 5 })
		}
		const plain = postgres(dbUrl, { max: 1, onnotice: () => {}, ...pgInferOptions })
		try {
			const db = sqlMigrations({ driver: postgresSqlDriver({ sql: plain }) })
				.apply(`create schema if not exists public;`)
				.database()
			const rows = await db.query(`select count(*) as n, 1.5::numeric as m`)
			expectType<typeof rows>(toBe<{ n: string; m: string }[]>())
			assert.equal(typeof rows[0]!.n, "string")
		} finally {
			await plain.end({ timeout: 5 })
		}
	})
})

describe("PGT-69 Check (real PostgreSQL)", { skip: url === undefined }, () => {
	// PGT-69: a `postgres` client created by the user with custom `types` parsers returns the same parsed values from a
	// raw `sql` call before and after `sqlMigrations(...).database(driver)` and a `db.query` on it.
	it("PGT-69: custom `types` parsers give the same values from a raw sql call before and after dbtyper uses the client", async () => {
		const sql = postgres(dbUrl, {
			max: 1,
			onnotice: () => {},
			...pgInferOptions,
			types: {
				bigint: postgres.BigInt,
				shout: {
					to: 25,
					from: [25],
					serialize: (x: unknown) => String(x),
					parse: (x: string) => x.toUpperCase(),
				},
			},
		})
		try {
			const raw = () => sql.unsafe(`select 'abc'::text as t, 5::int8 as n`)
			const before = [...(await raw())]
			assert.deepEqual(before, [{ t: "ABC", n: 5n }])
			const db = sqlMigrations({ driver: postgresSqlDriver({ sql, bigint: true }) })
				.apply(`create schema if not exists public;`)
				.database()
			const typed = await db.query(`select 'abc'::text as t, 5::int8 as n`)
			assert.equal(typed.length, 1)
			const after = [...(await raw())]
			assert.deepEqual(after, before)
		} finally {
			await sql.end({ timeout: 5 })
		}
	})
})
