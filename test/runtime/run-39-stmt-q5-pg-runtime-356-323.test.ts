// #356, #323: run-time bugs of postgresSqlDriver against a real PostgreSQL (TEST-6, skipped without DBTYPER_PG_URL).
// #356: a `tx.query` while a `tx.stream` is read waited for ever (postgres.js's cursor held the transaction's one
// connection); the stream of a transaction is now an SQL cursor (RUN-16, RUN-32, RUN-39). Every such test has a timeout.
// #323: several statements in `query` (STMT-Q5 A).
import assert from "node:assert/strict"
import { after, before, describe, it } from "node:test"
import postgres from "postgres"

import { sqlMigrations } from "../../src/index.ts"
import { postgresSqlDriver } from "../../src/postgres/index.ts"
import { pgInferOptions } from "../test-utils/pg-client-options.ts"
import { testEnv } from "../test-utils/test-env.ts"

const url = testEnv.DBTYPER_PG_URL
const sql = postgres(url ?? "postgres://skipped@127.0.0.1:1/skipped", { max: 4, onnotice: () => {}, ...pgInferOptions })
const ddl = `create table r356_items (id integer primary key, note text);`
const db = sqlMigrations({ driver: postgresSqlDriver({ sql, pageSize: 7 }) })
	.apply(ddl)
	.database()
const openCursors = async (): Promise<unknown> =>
	(await sql.unsafe(`select count(*)::int as n from pg_cursors where name like 'dbtyper_cursor_%'`))[0]?.["n"]
const HANG = { timeout: 10_000 }

describe("#356 #323 postgresSqlDriver against a real PostgreSQL", { skip: url === undefined }, () => {
	before(async () => {
		await sql.unsafe(`drop table if exists r356_items; ${ddl}`)
	})
	after(async () => {
		await sql.unsafe(`drop table if exists r356_items`)
		await sql.end({ timeout: 5 })
	})
	const fill = async (n: number) => {
		await sql.unsafe(`truncate r356_items`)
		await sql.unsafe(`insert into r356_items select g, null from generate_series(1, ${n}) g`)
	}

	it("RUN-39, RUN-32: tx.query inside a for-await over tx.stream resolves (#356 hang)", HANG, async () => {
		await fill(30)
		const seen = await db.transaction(async tx => {
			const counts: number[] = []
			for await (const row of await tx.stream("select id from r356_items order by id;")) {
				if (row.id % 10 === 0) {
					await tx.query("update r356_items set note = 'seen' where id = :id;", { id: row.id })
					counts.push((await tx.query("select count(note)::int as n from r356_items;"))[0]?.n ?? -1)
				}
			}
			return counts
		})
		assert.deepEqual(seen, [1, 2, 3])
		assert.equal(await openCursors(), 0)
	})

	it("RUN-16: a tx.stream with parameters yields every row in order, across batches of pageSize", HANG, async () => {
		await fill(30)
		const ids = await db.transaction(async tx =>
			(
				await Array.fromAsync(
					await tx.stream("select id from r356_items where id > :min order by id;", { min: 5 }),
				)
			).map(r => r.id),
		)
		assert.deepEqual(
			ids,
			Array.from({ length: 25 }, (_, i) => i + 6),
		)
	})

	it("RUN-39: break closes the cursor at once; the transaction goes on and commits", HANG, async () => {
		await fill(30)
		await db.transaction(async tx => {
			for await (const _row of await tx.stream(
				"with t as (select id from r356_items) select id from t order by id;",
			))
				break
			assert.equal(
				(
					await tx.queryUntyped(
						"select count(*)::int as n from pg_cursors where name like 'dbtyper_cursor_%';",
					)
				)[0]?.["n"],
				0,
			)
			await tx.query("update r356_items set note = 'after' where id = 1;")
		})
		assert.equal((await sql.unsafe(`select note from r356_items where id = 1`))[0]?.["note"], "after")
	})

	it(
		"RUN-12, RUN-39: a data change with RETURNING streams in a transaction, and tx.query runs while it is read",
		HANG,
		async () => {
			await fill(10)
			const out = await db.transaction(async tx => {
				const ids: number[] = []
				for await (const row of await tx.stream(
					"update r356_items set note = 'u' where id <= 3 returning id;",
				)) {
					ids.push(row.id)
					await tx.query("select 1 as x;")
				}
				return ids.sort((a, b) => a - b)
			})
			assert.deepEqual(out, [1, 2, 3])
		},
	)

	it(
		"RUN-39: a stream read inside a nested transaction (savepoint) and tx.query between its rows",
		HANG,
		async () => {
			await fill(20)
			const n = await db.transaction(async tx =>
				tx.transaction(async t2 => {
					let rows = 0
					for await (const _row of await t2.stream("select id from r356_items;")) {
						rows++
						await t2.query("select 1 as x;")
					}
					return rows
				}),
			)
			assert.equal(n, 20)
		},
	)

	it("STMT-Q5: query without parameters returns the rows of the last statement (#323)", async () => {
		await fill(3)
		const rows = await db.query("update r356_items set note = 'x'; select id from r356_items order by id;")
		assert.deepEqual(rows, [{ id: 1 }, { id: 2 }, { id: 3 }])
	})

	it("STMT-Q5: several statements with parameters, and in stream, reject before anything is sent (#323)", async () => {
		await fill(3)
		await assert.rejects(
			db.query("update r356_items set note = 'p' where id = :id; select id from r356_items where id = :id;", {
				id: 1,
			}),
			/PostgreSQL cannot run several statements with parameters in one call/,
		)
		await assert.rejects(
			db.stream("update r356_items set note = 's'; select id from r356_items;"),
			/PostgreSQL cannot stream several statements/,
		)
		assert.equal((await sql.unsafe(`select count(note)::int as n from r356_items`))[0]?.["n"], 0)
	})
})
