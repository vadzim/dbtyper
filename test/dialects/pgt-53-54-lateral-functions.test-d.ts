// Integration Test: PGT-53, PGT-54 Checks (verification/postgres.md @ dbtyper-spec bd00ebf, design/correlated-subqueries):
// LATERAL and implicitly LATERAL set-returning function calls in FROM; jsonb_each / json_each and their *_text forms
import { sqlMigrations, type GetQueryError } from "../../src/core/sql-database.ts"
import { mockDriver, sqliteMockDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"
import type { DbtyperError } from "../../src/dbtyper-error.ts"
import type { JsonValue } from "../../src/postgres/postgres-type-map.ts"

type Code<E> = E extends { __sql_parser_error_code__: infer C } ? C : never
type IsJson<T> = [T] extends [JsonValue] ? ([JsonValue] extends [T] ? true : false) : false
/** A result row as `[other columns, whether column K is exactly JsonValue]` (a direct compare hits TS2589). */
type JsonCol<R, K extends string> = R extends readonly (infer Row)[]
	? K extends keyof Row
		? [{ [P in Exclude<keyof Row, K>]: Row[P] }, IsJson<Row[K]>]
		: never
	: never
const pg = sqlMigrations({ driver: mockDriver })
	.apply(
		`create table d (id int not null, doc jsonb not null, tags text[] not null);
		create table c (checkpoint jsonb not null);
		create table j (doc json);`,
	)
	.database()
const sl = sqlMigrations({ driver: sqliteMockDriver })
	.apply(`create table d (id integer not null, doc text not null)`)
	.database()

// Check PGT-53: `select d.id, e.value from d cross join lateral jsonb_array_elements(d.doc) e`
const _a = await pg.query(`select d.id, e.value from d cross join lateral jsonb_array_elements(d.doc) e`)
expectType<JsonCol<typeof _a, "value">>(toBe<[{ id: number }, true]>())
// Check PGT-53: `select d.id, t from d, lateral unnest(d.tags) t`
const _b = await pg.query(`select d.id, t from d, lateral unnest(d.tags) t`)
expectType<typeof _b>(toBe<{ id: number; t: string }[]>())
// Check PGT-53: `select d.id, t.tag from d left join lateral unnest(d.tags) as t(tag) on true`
const _c = await pg.query(`select d.id, t.tag from d left join lateral unnest(d.tags) as t(tag) on true`)
expectType<typeof _c>(toBe<{ id: number; tag: string | null }[]>())
// Check PGT-53: `select d.id, x from d join unnest(d.tags) x on true` (no LATERAL)
const _d = await pg.query(`select d.id, x from d join unnest(d.tags) x on true`)
expectType<typeof _d>(toBe<{ id: number; x: string }[]>())
// Check PGT-53: `select d.id, x from d, unnest(d.tags) x` (no LATERAL, after a comma)
const _e = await pg.query(`select d.id, x from d, unnest(d.tags) x`)
expectType<typeof _e>(toBe<{ id: number; x: string }[]>())
// Check PGT-53: `select x from unnest(d.tags) x cross join d` → dbtyper:2307
const qF = `select x from unnest(d.tags) x cross join d` as const
// @ts-expect-error
await pg.query(qF)
expectType<Code<GetQueryError<typeof pg, typeof qF>>>(toBe<2307>())
// Check PGT-53: `select d.id from d right join lateral unnest(d.tags) x on true` → dbtyper:1125
const qG = `select d.id from d right join lateral unnest(d.tags) x on true` as const
// @ts-expect-error
await pg.query(qG)
expectType<Code<GetQueryError<typeof pg, typeof qG>>>(toBe<1125>())
// Check PGT-53: `select t.a from d cross join lateral unnest(d.tags) as t(a, b)` → dbtyper:3648
const qH = `select t.a from d cross join lateral unnest(d.tags) as t(a, b)` as const
// @ts-expect-error
await pg.query(qH)
expectType<GetQueryError<typeof pg, typeof qH>>(
	toBe<DbtyperError<3648, "Too many column aliases for function unnest: it has 1 columns">>(),
)
// Check PGT-53: SQLite `select d.id from d cross join lateral json_each(d.doc) e` → dbtyper:1900
const qI = `select d.id from d cross join lateral json_each(d.doc) e` as const
// @ts-expect-error
await sl.query(qI)
expectType<Code<GetQueryError<typeof sl, typeof qI>>>(toBe<1900>())

// Check PGT-54: `select key, value from jsonb_each_text('{}'::jsonb)` (langgraphjs trial, row 1)
const _j = await pg.query(`select key, value from jsonb_each_text('{}'::jsonb)`)
expectType<typeof _j>(toBe<{ key: string; value: string | null }[]>())
// Check PGT-54: `select v.key, v.value from c cross join lateral jsonb_each(c.checkpoint) as v` (langgraphjs, row 2)
const _k = await pg.query(`select v.key, v.value from c cross join lateral jsonb_each(c.checkpoint) as v`)
expectType<JsonCol<typeof _k, "value">>(toBe<[{ key: string }, true]>())
// Check PGT-54: `select e.key, e.value from j, json_each(j.doc) e`
const _l = await pg.query(`select e.key, e.value from j, json_each(j.doc) e`)
expectType<JsonCol<typeof _l, "value">>(toBe<[{ key: string }, true]>())

// PGT-53: `RIGHT` / `FULL JOIN f(…)` without LATERAL whose arguments read the left side → 1125; one that does not is typed
const qR = `select d.id from d right join unnest(d.tags) x on true` as const
// @ts-expect-error
await pg.query(qR)
expectType<Code<GetQueryError<typeof pg, typeof qR>>>(toBe<1125>())
const _r = await pg.query(`select d.id, x from d full join unnest(array[1, 2]) x on true`)
expectType<typeof _r>(toBe<{ id: number | null; x: number | null }[]>())
// PGT-53: an argument naming an unknown item is the usual unknown-column error
const qU = `select d.id from d cross join lateral unnest(z.tags) x` as const
// @ts-expect-error
await pg.query(qU)
expectType<Code<GetQueryError<typeof pg, typeof qU>>>(toBe<2307>())
// PGT-53: a column alias list renames a table function's columns in order; too many is 3648
const _m = await pg.query(`select e.k, e.v from d cross join lateral jsonb_each_text(d.doc) as e(k, v)`)
expectType<typeof _m>(toBe<{ k: string; v: string | null }[]>())
const _m1 = await pg.query(`select e.k, e.value from d, jsonb_each(d.doc) e(k)`)
expectType<JsonCol<typeof _m1, "value">>(toBe<[{ k: string }, true]>())
const qM = `select e.k from d cross join lateral jsonb_each(d.doc) as e(k, v, w)` as const
// @ts-expect-error
await pg.query(qM)
expectType<GetQueryError<typeof pg, typeof qM>>(
	toBe<DbtyperError<3648, "Too many column aliases for function jsonb_each: it has 2 columns">>(),
)
// PGT-53 with SEL-18: LEFT JOIN LATERAL of a table function makes its columns nullable (`JsonValue` holds null)
const _n = await pg.query(`select d.id, e.key, e.value from d left join lateral jsonb_each(d.doc) e on true`)
expectType<JsonCol<typeof _n, "value">>(toBe<[{ id: number; key: string | null }, true]>())
// PGT-54: unqualified columns, `*`, and in the select list jsonb_each is not a value (FROM only)
const _o = await pg.query(`select key from c, jsonb_each(c.checkpoint)`)
expectType<typeof _o>(toBe<{ key: string }[]>())
const _p = await pg.query(`select * from jsonb_each_text('{"a":1}'::jsonb)`)
expectType<typeof _p>(toBe<{ key: string; value: string | null }[]>())
const qS = `select jsonb_each(c.checkpoint) from c` as const
// @ts-expect-error
await pg.query(qS)
expectType<Code<GetQueryError<typeof pg, typeof qS>>>(toBe<3619>())

// The langgraphjs trial (dbtyper#331), rows 1 and 2, as written there
const lg = sqlMigrations({ driver: mockDriver })
	.apply(`create table public.checkpoints (thread_id text not null, checkpoint jsonb not null)`)
	.database()
const _lg1 = await lg.query(`SELECT key, value FROM jsonb_each_text('{}'::jsonb)`)
expectType<typeof _lg1>(toBe<{ key: string; value: string | null }[]>())
const _lg2 = await lg.query(`SELECT v.key FROM public.checkpoints c CROSS JOIN LATERAL jsonb_each(c.checkpoint) AS v`)
expectType<typeof _lg2>(toBe<{ key: string }[]>())
const _lg3 = await lg.query(
	`SELECT c.thread_id FROM public.checkpoints c CROSS JOIN LATERAL (SELECT 1 FROM public.checkpoints) AS x`,
)
expectType<typeof _lg3>(toBe<{ thread_id: string }[]>())
