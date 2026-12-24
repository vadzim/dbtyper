// Check PGT-36 of verification/postgres.md, written from the Check (not from the implementation).
// Clause 1 uses the installed `postgres` (3 or 4, CI runs both): with 4 `postgres(url)` throws naming `infer: true`;
// with 3 it gives a driver; `postgres(url, { infer: true })` gives a driver on either major. `postgres()` connects lazily.
// Clause 2 is opt-in: skipped unless DBTYPER_PG_URL is set (a real PostgreSQL).
import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { join } from "node:path"
import { after, describe, it } from "node:test"
import postgres from "postgres"
import * as z from "zod"

import { postgresSqlDriver } from "../../src/postgres/index.ts"
import { pgInferOptions } from "../test-utils/pg-client-options.ts"
import { testEnv } from "../test-utils/test-env.ts"

const installed = z
	.object({ version: z.string() })
	.parse(
		JSON.parse(
			await readFile(
				join(
					process.env["DBTYPER_PG_PREFIX"] ?? join(import.meta.dirname, "..", ".."),
					"node_modules",
					"postgres",
					"package.json",
				),
				"utf8",
			),
		),
	)
const major = Number(installed.version.split(".")[0])
const lazy = "postgres://skipped@127.0.0.1:1/skipped"

describe("PGT-36 postgres 4 needs infer: true", () => {
	it("PGT-36: a client without `infer: true` throws naming it with 4, gives a driver with 3", async () => {
		const sql = postgres(lazy)
		try {
			if (major >= 4) assert.throws(() => postgresSqlDriver({ sql }), /infer: true/)
			else assert.ok(postgresSqlDriver({ sql }))
		} finally {
			await sql.end({ timeout: 1 })
		}
	})
	it("PGT-36: `postgres(url, { infer: true })` gives a driver", async () => {
		const sql = postgres(lazy, { max: 1, ...pgInferOptions })
		try {
			assert.ok(postgresSqlDriver({ sql }))
		} finally {
			await sql.end({ timeout: 1 })
		}
	})
})

describe(
	"PGT-36 timestamp without time zone in session TimeZone Europe/Minsk",
	{ skip: testEnv.DBTYPER_PG_URL === undefined },
	() => {
		const sql = postgres(testEnv.DBTYPER_PG_URL ?? lazy, { max: 1, onnotice: () => {}, ...pgInferOptions })
		after(() => sql.end({ timeout: 5 }))
		it("PGT-36: inserting new Date('2026-01-01T12:00:00Z') as $1 then `select ts::text` gives 2026-01-01 15:00:00", async () => {
			await sql.unsafe(`set time zone 'Europe/Minsk'`)
			await sql.unsafe(`drop table if exists pgt36_ts`)
			await sql.unsafe(`create table pgt36_ts (ts timestamp not null)`)
			try {
				await sql.unsafe(`insert into pgt36_ts (ts) values ($1)`, [new Date("2026-01-01T12:00:00Z")])
				const rows = await sql.unsafe(`select ts::text as t from pgt36_ts`)
				assert.equal(rows[0]?.["t"], "2026-01-01 15:00:00")
			} finally {
				await sql.unsafe(`drop table if exists pgt36_ts`)
			}
		})
	},
)
