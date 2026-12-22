// Run-time halves of Check FN-12, FN-27, FN-30, FN-31, FN-57 and FN-58 on a real PostgreSQL (#406): window results come
// back with the type the Check gives (row_number, rank and count are bigint: string; sum of numeric: string | null;
// first_value, last_value and max of an integer: number | null). The type side: test/dialects/fn-30-35-named-windows-214.test-d.ts,
// pgt-33-sqlt-51-first-last-value-frame-320.test-d.ts.
// Opt-in: skipped unless DBTYPER_PG_URL is set (scripts/test-real-postgres.ts gives it a database of its own).
import assert from "node:assert/strict"
import { after, before, describe, it } from "node:test"
import postgres from "postgres"

import { sqlMigrations } from "../../src/core/sql-database.ts"
import { postgresSqlDriver } from "../../src/postgres/index.ts"
import { pgInferOptions } from "../test-utils/pg-client-options.ts"
import { testEnv } from "../test-utils/test-env.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

const url = testEnv.DBTYPER_PG_URL
const sql = postgres(url ?? "postgres://skipped@127.0.0.1:1/skipped", { max: 1, onnotice: () => {}, ...pgInferOptions })
const schema = `create table sales (id integer not null, product text not null, amount numeric not null);
create table t (id integer primary key, qty integer not null, note text);`
const drop = `drop table if exists sales; drop table if exists t;`
const db = sqlMigrations({ driver: postgresSqlDriver({ sql }) })
	.apply(schema)
	.database()
const plain = (rows: readonly object[]) => rows.map(r => ({ ...r }))

describe("window functions, run-time halves (PostgreSQL)", { skip: url === undefined }, () => {
	before(async () => {
		await sql.unsafe(drop)
		await sql.unsafe(schema)
		await sql.unsafe(`insert into sales values (1, 'p', 10), (2, 'p', 30), (3, 'q', 20);
			insert into t values (1, 10, null), (2, 20, 'n'), (3, 30, 'm')`)
	})
	after(async () => {
		await sql.unsafe(drop)
		await sql.end({ timeout: 5 })
	})

	it("Check FN-12, FN-27: row_number, rank and count over are strings, sum over numeric is string | null", async () => {
		const ranks = await db.query(
			`select row_number() over (order by amount) as row_num, rank() over (order by amount) as rank_num from sales order by id`,
		)
		expectType<typeof ranks>(toBe<{ row_num: string; rank_num: string }[]>())
		assert.deepEqual(plain(ranks), [
			{ row_num: "1", rank_num: "1" },
			{ row_num: "3", rank_num: "3" },
			{ row_num: "2", rank_num: "2" },
		])
		const agg = await db.query(`select count(*) over () as n, sum(amount) over () as s from sales limit 1`)
		expectType<typeof agg>(toBe<{ n: string; s: string | null }[]>())
		assert.deepEqual(plain(agg), [{ n: "3", s: "60" }])
	})

	it("Check FN-30, FN-31: a named window gives the same rows as the inline one", async () => {
		const named = await db.query(
			`select row_number() over w as rn from sales window w as (partition by product order by amount desc) order by id`,
		)
		expectType<typeof named>(toBe<{ rn: string }[]>())
		assert.deepEqual(plain(named), [{ rn: "2" }, { rn: "1" }, { rn: "1" }])
		const viaBase = await db.query(
			`select row_number() over (w order by amount) as rn from sales window w as (partition by product) order by id`,
		)
		assert.deepEqual(plain(viaBase), [{ rn: "1" }, { rn: "2" }, { rn: "1" }])
		const sums = await db.query(`select sum(amount) over w as s from sales window w as (order by id) order by id`)
		const inline = await db.query(`select sum(amount) over (order by id) as s from sales order by id`)
		expectType<typeof sums>(toBe<typeof inline>())
		assert.deepEqual(plain(sums), plain(inline))
		assert.deepEqual(plain(sums), [{ s: "10" }, { s: "40" }, { s: "60" }])
		const fl = await db.query(
			`select first_value(qty) over w as a, last_value(qty) over (w) as b from t window w as (order by id) order by id`,
		)
		expectType<typeof fl>(toBe<{ a: number | null; b: number | null }[]>())
		assert.deepEqual(plain(fl), [
			{ a: 10, b: 10 },
			{ a: 10, b: 20 },
			{ a: 10, b: 30 },
		])
		const framed = await db.query(
			`select first_value(qty) over (w rows 2 preceding) as a from t window w as (order by id) order by id`,
		)
		expectType<typeof framed>(toBe<{ a: number }[]>())
		assert.deepEqual(plain(framed), [{ a: 10 }, { a: 10 }, { a: 10 }])
	})

	it("Check FN-57: frame offsets give number | null (max) and string (count), NULL where the frame is empty", async () => {
		const rows = await db.query(
			`select max(qty) over (order by id rows between 1 preceding and 1 preceding) as m, count(*) over (order by id rows between 1 following and 2 following) as n from t order by id`,
		)
		expectType<typeof rows>(toBe<{ m: number | null; n: string }[]>())
		assert.deepEqual(plain(rows), [
			{ m: null, n: "2" },
			{ m: 10, n: "1" },
			{ m: 20, n: "0" },
		])
	})

	it("Check FN-58: first_value and last_value over a frame that can be empty are number | null", async () => {
		const rows = await db.query(
			`select first_value(qty) over (order by id rows between 1 following and 2 following) as fv, last_value(qty) over (order by id rows between 2 preceding and 1 preceding) as lv from t order by id`,
		)
		expectType<typeof rows>(toBe<{ fv: number | null; lv: number | null }[]>())
		assert.deepEqual(plain(rows), [
			{ fv: 20, lv: null },
			{ fv: 30, lv: 10 },
			{ fv: null, lv: 20 },
		])
		const excl = await db.query(
			`select last_value(qty) over (order by id rows between current row and current row exclude current row) as a, first_value(qty) over (order by id groups between current row and current row exclude group) as b from t order by id`,
		)
		expectType<typeof excl>(toBe<{ a: number | null; b: number | null }[]>())
		assert.deepEqual(plain(excl), [
			{ a: null, b: null },
			{ a: null, b: null },
			{ a: null, b: null },
		])
		const whole = await db.query(
			`select first_value(qty) over (order by id) as a, first_value(qty) over (order by id rows 2 preceding) as b, last_value(qty) over (order by id range between 1 preceding and 1 following exclude ties) as c from t order by id`,
		)
		expectType<typeof whole>(toBe<{ a: number; b: number; c: number }[]>())
		assert.deepEqual(plain(whole), [
			{ a: 10, b: 10, c: 20 },
			{ a: 10, b: 10, c: 30 },
			{ a: 10, b: 10, c: 30 },
		])
		const note = await db.query(`select first_value(note) over (order by id) as a from t order by id`)
		expectType<typeof note>(toBe<{ a: string | null }[]>())
		assert.deepEqual(plain(note), [{ a: null }, { a: null }, { a: null }])
	})
})
