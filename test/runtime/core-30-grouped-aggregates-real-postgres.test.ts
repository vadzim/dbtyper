// Check CORE-30 (property), PostgreSQL side (#361): run against a real PostgreSQL with every table empty, then with
// NULLs in every nullable column, every column the query's type gives as non-null holds no NULL in any returned row.
// The same cases as the SQLite run (core-30-grouped-aggregates-sqlite.test.ts) plus the PostgreSQL-only lines of the
// Check (OVER, array_agg, json_agg, HAVING, a derived table, a WHERE-narrowed argument).
// The type side: test/dialects/core-30-check-postgres.test-d.ts.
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

const schema = `create table users (id integer not null, name text not null, email text);
create table posts (id integer not null, user_id integer not null, title text);
create view totals as select user_id, sum(id) as total from posts group by user_id;`

/** The columns of a row type that are not nullable. */
type NonNullKeys<R> = { [K in keyof R]-?: null extends R[K] ? never : K }[keyof R] & string

/** Users 1 and 2 (2 has no post), posts with NULL titles; every nullable column holds NULL. */
const seedWithNulls = `insert into users values (1, 'a', null), (2, 'b', null);
insert into posts values (1, 1, null), (2, 1, null), (3, 3, null);`

const db = sqlMigrations({ driver: postgresSqlDriver({ sql }) })
	.apply(schema)
	.database()

function assertNoNull(rows: readonly Record<string, unknown>[], keys: readonly string[], what: string) {
	for (const [i, row] of rows.entries()) {
		for (const k of keys) assert.notEqual(row[k], null, `${what}: row ${i} column ${k}`)
	}
}

describe(
	"CORE-30 (property): a non-null aggregate column holds no NULL (PostgreSQL)",
	{ skip: url === undefined },
	() => {
		before(async () => {
			await sql.unsafe(`drop view if exists totals; drop table if exists posts; drop table if exists users;`)
			await sql.unsafe(schema)
		})
		after(async () => {
			await sql.unsafe(`drop view if exists totals; drop table if exists posts; drop table if exists users;`)
			await sql.end({ timeout: 5 })
		})

		for (const [label, seed] of [
			["empty tables", ""],
			["NULLs in every nullable column", seedWithNulls],
		] as const) {
			it(label, async () => {
				await sql.unsafe(`truncate posts, users`)
				if (seed) await sql.unsafe(seed)

				const grouped = await db.query(
					`select user_id, max(p.id) as m, sum(p.id) as s, avg(p.id) as a, string_agg(name, ',') as g, count(*) as c from posts p join users u on u.id = p.user_id group by user_id`,
				)
				const groupedKeys = ["user_id", "m", "s", "a", "g", "c"] as const
				expectType<NonNullKeys<(typeof grouped)[number]>>(toBe<(typeof groupedKeys)[number]>())
				assertNoNull(grouped, groupedKeys, "grouped")

				const ungrouped = await db.query(
					`select max(p.id) as m, sum(p.id) as s, avg(p.id) as a, string_agg(name, ',') as g, count(*) as c from posts p join users u on u.id = p.user_id`,
				)
				const ungroupedKeys = ["c"] as const
				expectType<NonNullKeys<(typeof ungrouped)[number]>>(toBe<(typeof ungroupedKeys)[number]>())
				assertNoNull(ungrouped, ungroupedKeys, "ungrouped")

				const outer = await db.query(
					`select u.id, max(p.id) as m from users u left join posts p on p.user_id = u.id group by u.id`,
				)
				const outerKeys = ["id"] as const
				expectType<NonNullKeys<(typeof outer)[number]>>(toBe<(typeof outerKeys)[number]>())
				assertNoNull(outer, outerKeys, "outer")

				const kept = await db.query(
					`select user_id, max(title) as t, max(id) filter (where id > 1) as f, sum(id) over () as w from posts group by user_id, id`,
				)
				const keptKeys = ["user_id"] as const
				expectType<NonNullKeys<(typeof kept)[number]>>(toBe<(typeof keptKeys)[number]>())
				assertNoNull(kept, keptKeys, "kept")

				const narrowed = await db.query(
					`select user_id, max(title) as t from posts where title is not null group by user_id`,
				)
				const narrowedKeys = ["user_id", "t"] as const
				expectType<NonNullKeys<(typeof narrowed)[number]>>(toBe<(typeof narrowedKeys)[number]>())
				assertNoNull(narrowed, narrowedKeys, "narrowed")

				const _having = await db.query(`select max(id) as m from users having count(*) > 0`)
				expectType<typeof _having>(toBe<{ m: number | null }[]>())

				const view = await db.query(`select total from totals`)
				const viewKeys = ["total"] as const
				expectType<NonNullKeys<(typeof view)[number]>>(toBe<(typeof viewKeys)[number]>())
				assertNoNull(view, viewKeys, "view")

				const derived = await db.query(`select d.m from (select max(id) as m from posts group by user_id) d`)
				const derivedKeys = ["m"] as const
				expectType<NonNullKeys<(typeof derived)[number]>>(toBe<(typeof derivedKeys)[number]>())
				assertNoNull(derived, derivedKeys, "derived")

				const arr = await db.query(`select user_id, array_agg(title) as t from posts group by user_id`)
				const arrKeys = ["user_id", "t"] as const
				expectType<NonNullKeys<(typeof arr)[number]>>(toBe<(typeof arrKeys)[number]>())
				assertNoNull(arr, arrKeys, "array_agg grouped")
				const _arrAll = await db.query(`select array_agg(title) as t from posts`)
				expectType<typeof _arrAll>(toBe<{ t: readonly (string | null)[] | null }[]>())

				const json = await db.query(`select user_id, json_agg(title) as j from posts group by user_id`)
				const jsonKeys = ["user_id", "j"] as const
				expectType<NonNullKeys<(typeof json)[number]>>(toBe<(typeof jsonKeys)[number]>())
				assertNoNull(json, jsonKeys, "json_agg grouped")
			})
		}
	},
)
