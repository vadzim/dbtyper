// #404, PGT-12 (parameters): an array parameter of every element type the type map allows reaches a real PostgreSQL
// as an array, both into an array column (`insert … values (:a)`) and on the right of `= any(:a)`. Before #404,
// postgres 3 sent a `Date[]`/`boolean[]`/`bigint[]` parameter as its ELEMENT type, and postgres 4 typed a mixed array
// (`[2n, "1.5"]` for `numeric[]`) by its first element, so these statements failed on the server. Runs when DBTYPER_PG_URL is set (scripts/test-real-postgres.ts), on postgres 3 and 4.
import assert from "node:assert/strict"
import { after, describe, it } from "node:test"
import postgres from "postgres"

import { sqlMigrations } from "../../src/core/sql-database.ts"
import { postgresSqlDriver } from "../../src/postgres/index.ts"
import { testEnv } from "../test-utils/test-env.ts"
import { pgInferOptions } from "../test-utils/pg-client-options.ts"

const url = testEnv.DBTYPER_PG_URL

const schema = `create table pgarr (
	id integer not null,
	i integer[], b bigint[], n numeric[], s text[], o boolean[], d date[], tz timestamptz[], j json[], jb jsonb[], u uuid[], ba bytea[],
	tz1 timestamptz, o1 boolean, d1 date, jv jsonb
);`

const day = new Date("2024-01-02T00:00:00Z")
const moment = new Date("2024-01-02T03:04:05Z")
const uuid = "a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11"

describe("#404 PGT-12: array parameters on a real PostgreSQL", { skip: url === undefined }, () => {
	const sql = postgres(url ?? "postgres://skipped@127.0.0.1:1/skipped", {
		max: 1,
		onnotice: () => {},
		...pgInferOptions,
	})
	const db = () =>
		sqlMigrations({ driver: postgresSqlDriver({ sql }) })
			.apply(schema)
			.database()
	const reset = async () => {
		await sql.unsafe(`drop table if exists pgarr`)
		await sql.unsafe(schema)
	}

	it("#404 PGT-12: insert into int, bigint, numeric, text, bool, date, timestamptz, json, jsonb, uuid, bytea arrays and a JSON array value", async () => {
		await reset()
		await db().query(
			`insert into pgarr (id, i, b, n, s, o, d, tz, j, jb, u, ba, jv) values (1, :i, :b, :n, :s, :o, :d, :tz, :j, :jb, :u, :ba, :jv)`,
			{
				i: [1, 2],
				b: [9007199254740993n, "2", 3],
				n: [2n, "1.5", 3],
				s: ["a", "b"],
				o: [true, false],
				d: ["2024-01-03", day],
				tz: [moment],
				j: [{ a: 1 }],
				jb: [{ a: 1 }, { b: [true] }, [true]],
				u: [uuid],
				ba: [new Uint8Array([1, 2])],
				jv: [true, 2],
			},
		)
		const [row] = await db().query(`select i, b, n, s, o, d, tz, jb, u, jv from pgarr where id = 1`)
		assert.deepEqual(row!.i, [1, 2])
		assert.deepEqual(row!.b, ["9007199254740993", "2", "3"])
		assert.deepEqual(row!.n, ["2", "1.5", "3"])
		assert.deepEqual(row!.s, ["a", "b"])
		assert.deepEqual(row!.o, [true, false])
		assert.equal(row!.d?.length, 2)
		assert.equal(row!.tz?.[0]?.getTime(), moment.getTime())
		assert.deepEqual(row!.jb, [{ a: 1 }, { b: [true] }, [true]]) // #409: an element that is a JS array
		assert.deepEqual(row!.u, [uuid])
		assert.deepEqual(row!.jv, [true, 2])
	})

	it("#404 PGT-12: `= any(:a)` with a Date[], boolean[], bigint[] and the other element types", async () => {
		await reset()
		await sql.unsafe(`insert into pgarr (id, i, b, n, s, o, d, tz, jb, u, ba, tz1, o1, d1)
			values (1, '{1}', '{2}', '{1.5}', '{a}', '{t}', '{2024-01-02}', '{2024-01-02T03:04:05Z}', '{"{\\"a\\":1}"}',
				'{${uuid}}', '{"\\\\x0102"}', '2024-01-02T03:04:05Z', true, '2024-01-02')`)
		assert.deepEqual(await db().query(`select id from pgarr where tz1 = any(:ds)`, { ds: [moment] }), [{ id: 1 }])
		assert.deepEqual(await db().query(`select id from pgarr where o1 = any(:bs)`, { bs: [false, true] }), [
			{ id: 1 },
		])
		assert.deepEqual(await db().query(`select id from pgarr where d1 = any(:ds)`, { ds: [day] }), [{ id: 1 }])
		assert.deepEqual(await db().query(`select id from pgarr where i[1] = any(:a)`, { a: [1] }), [{ id: 1 }])
		assert.deepEqual(await db().query(`select id from pgarr where b[1] = any(:a)`, { a: [2n] }), [{ id: 1 }])
		assert.deepEqual(await db().query(`select id from pgarr where n[1] = any(:a)`, { a: ["1.5"] }), [{ id: 1 }])
		assert.deepEqual(await db().query(`select id from pgarr where s[1] = any(:a)`, { a: ["a"] }), [{ id: 1 }])
		assert.deepEqual(await db().query(`select id from pgarr where o[1] = any(:a)`, { a: [false, true] }), [
			{ id: 1 },
		])
		assert.deepEqual(await db().query(`select id from pgarr where tz[1] = any(:a)`, { a: [moment] }), [{ id: 1 }])
		assert.deepEqual(await db().query(`select id from pgarr where jb[1] = any(:a)`, { a: [{ a: 1 }] }), [{ id: 1 }])
		assert.deepEqual(await db().query(`select id from pgarr where u[1] = any(:a)`, { a: [uuid] }), [{ id: 1 }])
		assert.deepEqual(
			await db().query(`select id from pgarr where ba[1] = any(:a)`, { a: [new Uint8Array([1, 2])] }),
			[{ id: 1 }],
		)
	})

	it("#409 PGT-12: a jsonb[] parameter whose elements are JS arrays or strings, as a value and on the right of `= any`", async () => {
		await reset()
		await db().query(`insert into pgarr (id, jb) values (1, :jb)`, { jb: [{ a: 1 }, [true], [[1], "x"], "s"] })
		const [row] = await db().query(`select jb from pgarr where id = 1`)
		assert.deepEqual(row!.jb, [{ a: 1 }, [true], [[1], "x"], "s"])
		assert.deepEqual(await db().query(`select id from pgarr where jb[2] = any(:a)`, { a: [[true], { z: 1 }] }), [
			{ id: 1 },
		])
	})

	it("#409 PGT-12: an array parameter whose type the statement does not fix is rejected by the server, not read as text", async () => {
		// `array_length(:a, 1)` gives the server no type for `:a`; it is sent untyped (untyped-array-params.ts), so the
		// server answers with its "could not determine data type" family of errors (42P18 / 42804) instead of
		// guessing text. dbtyper infers every array parameter's type from its context (FN-22, PARAM-21), so no query
		// reaches this; the Check keeps it that way.
		await assert.rejects(sql.unsafe(`select array_length($1, 1) as n`, [sql.typed(["a", "b"] as never, 0)]), {
			code: /^(42P18|42804)$/,
		})
		assert.deepEqual(
			[...(await sql.unsafe(`select array_length($1::text[], 1) as n`, [sql.typed(["a", "b"] as never, 0)]))],
			[{ n: 2 }],
		)
	})

	it("#404 PGT-12: a Date[] parameter in a stream inside a transaction (cursor path)", async () => {
		await reset()
		await sql.unsafe(`insert into pgarr (id, tz1) values (1, '2024-01-02T03:04:05Z'), (2, '2025-01-01T00:00:00Z')`)
		const rows = await db().transaction(async tx =>
			Array.fromAsync(await tx.stream(`select id from pgarr where tz1 = any(:ds) order by id`, { ds: [moment] })),
		)
		assert.deepEqual(rows, [{ id: 1 }])
	})

	after(async () => {
		await sql.unsafe(`drop table if exists pgarr`).catch(() => {})
		await sql.end({ timeout: 5 })
	})
})
