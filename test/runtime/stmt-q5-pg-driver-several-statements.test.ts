// STMT-Q5 (option A, #323): PostgreSQL `query` with several statements returns the rows of the last one; with parameters
// (or in `stream`) the driver refuses before sending, because PostgreSQL rejects several commands in a prepared statement.
import assert from "node:assert/strict"
import { describe, test } from "node:test"
import type postgres from "postgres"

import { hasSeveralStatements } from "../../src/postgres/has-several-statements.ts"
import { postgresSqlDriver } from "../../src/postgres/index.ts"

/** postgres.js `unsafe` without parameters resolves an array of result sets for several statements (connection.js). */
function fakeClient(answer: unknown) {
	const calls: unknown[][] = []
	const sql = Object.assign((): undefined => undefined, {
		options: { parsers: {} },
		unsafe: (...args: unknown[]) => {
			calls.push(args)
			return Object.assign(Promise.resolve(answer), {
				describe: async () => ({ columns: [{}] }),
				cursor: () => [],
			})
		},
	}) as unknown as ReturnType<typeof postgres>
	return { sql, calls }
}

describe("STMT-Q5 postgresSqlDriver: several statements", () => {
	test("STMT-Q5: without parameters the rows of the last result set are returned", async () => {
		const { sql } = fakeClient([[], [{ id: 1 }, { id: 2 }]])
		const rows = await postgresSqlDriver({ sql }).query(`update a set note = 'x'; select id from a`)
		assert.deepEqual(rows, [{ id: 1 }, { id: 2 }])
	})
	test("STMT-Q5: a single statement's rows (also empty) are returned as they are", async () => {
		assert.deepEqual(await postgresSqlDriver({ sql: fakeClient([{ a: 1 }]).sql }).query(`select 1 as a`), [
			{ a: 1 },
		])
		assert.deepEqual(await postgresSqlDriver({ sql: fakeClient([]).sql }).query(`select 1 where false`), [])
	})
	test("STMT-Q5: several statements with parameters reject before anything is sent", async () => {
		const { sql, calls } = fakeClient([])
		const d = postgresSqlDriver({ sql })
		await assert.rejects(
			d.query(`update a set note = 'x' where id = :id; select id from a where id = :id`, { id: 1 }),
			/several statements with parameters/,
		)
		await assert.rejects(d.query(`select $1; select $1`, [1]), /several statements with parameters/)
		assert.equal(calls.length, 0)
	})
	test("STMT-Q5: stream of several statements rejects; one statement with a trailing semicolon is fine", async () => {
		const { sql } = fakeClient([])
		const d = postgresSqlDriver({ sql })
		await assert.rejects(d.stream!(`select 1 as a; select 2 as b`), /cannot stream several statements/)
		await d.stream!(`select 1 as a;`)
	})
	test("STMT-Q5: hasSeveralStatements reads code only", () => {
		for (const one of [
			`select 1`,
			`select 1;`,
			`select 1;;  -- more`,
			`select 1; /* c */ `,
			`select ';x', "a;b", $$a; b$$`,
		])
			assert.equal(hasSeveralStatements(one), false, one)
		for (const many of [`select 1; select 2`, `select 1;/* c */select 2`, `select 1; 'x'`, `select 1;\n$$a$$`])
			assert.equal(hasSeveralStatements(many), true, many)
	})
})
