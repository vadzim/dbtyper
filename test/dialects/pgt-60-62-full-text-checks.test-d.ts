// Check lines PGT-60, PGT-61, PGT-62 and the PGT-64 `@@` and `to_tsvector` hint Checks of verification/postgres.md
// (spec 3eae3a3), written from the Checks (METHOD §6.5, test-first, #380). Un-skipped by #377.
import { sqlMigrations, type GetQueryError } from "../../src/core/sql-database.ts"
import type { DbtyperError } from "../../src/dbtyper-error.ts"
import type { JsonValue } from "../../src/postgres/postgres-type-map.ts"
import type { QueryParamTypes } from "../test-utils/query-param-types.ts"
import { mockDriver, sqliteDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

type Err<E> = E extends DbtyperError<infer C, infer M> ? [C, M] : E
type Code<E> = E extends DbtyperError<infer C, string> ? C : E
type Msg<E> = E extends DbtyperError<number, infer M> ? M : never
type IsJson<T> = [T] extends [JsonValue] ? ([JsonValue] extends [T] ? true : false) : false

const db = sqlMigrations({ driver: mockDriver })
	.apply(`create extension if not exists vector`)
	.apply(
		`create table items (id int primary key, body text not null, note text, embedding vector(3) not null, half halfvec(3), sparse sparsevec(5), bits bit(3) not null, tsv tsvector generated always as (to_tsvector('english', body)) stored)`,
	)
	.database()

// PGT-60
expectType<QueryParamTypes<typeof db, `select id from items where tsv @@ plainto_tsquery('english', $1)`, [string]>>(
	toBe<[string]>(),
)
const _a = await db.query(`select id from items where tsv @@ plainto_tsquery('english', $1)`, ["x"])
expectType<typeof _a>(toBe<{ id: number }[]>())
expectType<
	QueryParamTypes<typeof db, `select tsv @@ $1 as a, body @@ $2 as b, note @@ 'x' as c from items`, [string, string]>
>(toBe<[string, string]>())
const _b = await db.query(`select tsv @@ $1 as a, body @@ $2 as b, note @@ 'x' as c from items`, ["a", "b"])
expectType<typeof _b>(toBe<{ a: boolean | null; b: boolean; c: boolean | null }[]>())
expectType<Err<GetQueryError<typeof db, `select id from items where id @@ to_tsquery('a')`>>>(
	toBe<[3661, "Operator @@ does not take integer and tsquery"]>(),
)

// PGT-61
const _c = await db.query(
	`select tsv || tsv as a, to_tsquery('a') && to_tsquery('b') as b, to_tsquery('a') <-> to_tsquery('b') as c, !! to_tsquery('a') as d from items`,
)
expectType<typeof _c>(toBe<{ a: string | null; b: string; c: string; d: string }[]>())

// PGT-62
const _d = await db.query(
	`select ts_rank(tsv, to_tsquery('a')) as r, ts_rank_cd('{0.1,0.2,0.4,1.0}', tsv, to_tsquery('a'), 32) as rc, ts_headline('english', body, to_tsquery('a')) as h, setweight(to_tsvector(body), 'A') as w, numnode(to_tsquery('a')) as n, get_current_ts_config() as cfg from items`,
)
expectType<typeof _d>(toBe<{ r: number | null; rc: number | null; h: string; w: string; n: number; cfg: string }[]>())
const _e = await db.query(
	`select strip(tsv) as c, array_to_tsvector(array['a']) as d, length(tsv) as e, querytree(to_tsquery('a')) as f, tsvector_to_array(tsv) as g, ts_headline('{"a":"x"}'::jsonb, to_tsquery('x')) as h from items`,
)
expectType<(typeof _e)[number]["c"]>(toBe<string | null>())
expectType<(typeof _e)[number]["d"]>(toBe<string>())
expectType<(typeof _e)[number]["e"]>(toBe<number | null>())
expectType<(typeof _e)[number]["f"]>(toBe<string>())
expectType<(typeof _e)[number]["g"]>(toBe<readonly string[] | null>())
expectType<IsJson<(typeof _e)[number]["h"]>>(toBe<true>())
expectType<
	QueryParamTypes<
		typeof db,
		`select ts_rank(to_tsvector($1::regconfig, note), plainto_tsquery($1::regconfig, $2::text)) as r from items`,
		[string, string]
	>
>(toBe<[string, string]>())
const _f = await db.query(
	`select ts_rank(to_tsvector($1::regconfig, note), plainto_tsquery($1::regconfig, $2::text)) as r from items`,
	["english", "a"],
)
expectType<typeof _f>(toBe<{ r: number | null }[]>())
// no cast needed
expectType<QueryParamTypes<typeof db, `select to_tsvector($1, body) as v from items`, [string]>>(toBe<[string]>())
const _g = await db.query(`select to_tsvector($1, body) as v from items`, ["english"])
expectType<typeof _g>(toBe<{ v: string }[]>())

// PGT-64 (SQLite): `@@` is 1900; a text-search function is 3619 with the FTS5 hint
const _lite = sqlMigrations({ driver: sqliteDriver }).apply(`create table t (id integer, body text)`).database()
expectType<Code<GetQueryError<typeof _lite, `select id from t where body @@ 'a'`>>>(toBe<1900>())
expectType<Code<GetQueryError<typeof _lite, `select to_tsvector(body) as v from t`>>>(toBe<3619>())
expectType<
	Msg<
		GetQueryError<typeof _lite, `select to_tsvector(body) as v from t`>
	> extends `${string}Unknown function: to_tsvector. PostgreSQL full-text search; in SQLite use an FTS5 table and MATCH${string}`
		? true
		: false
>(toBe<true>())
