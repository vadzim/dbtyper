// PGT-55, PGT-59, PGT-60…PGT-63 (#386): the spec-compliance review findings of #365 (pgvector and full-text search).
import { sqlMigrations, type GetQueryError, type GetApplyError } from "../../src/core/sql-database.ts"
import type { DbtyperError } from "../../src/dbtyper-error.ts"
import { mockDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"
import type { QueryParamTypes } from "../test-utils/query-param-types.ts"

type Code<E> = E extends DbtyperError<infer C, string> ? C : E

const fts = sqlMigrations({ driver: mockDriver })
	.apply(
		`create table d (id int primary key, body text not null, tsv tsvector not null generated always as (to_tsvector('simple', body)) stored, ra real[] not null)`,
	)
	.database()

// PGT-62: a parameter in the 3-argument forms is typed by its position (the typed arguments pick the signature)
expectType<QueryParamTypes<typeof fts, `select ts_rank(tsv, to_tsquery('a'), $1) as r from d`, [number]>>(
	toBe<[number]>(),
)
expectType<QueryParamTypes<typeof fts, `select ts_rank($1, tsv, to_tsquery('a')) as r from d`, [number[]]>>(
	toBe<[readonly number[]]>(),
)
expectType<QueryParamTypes<typeof fts, `select ts_rank_cd($1, tsv, to_tsquery('a')) as r from d`, [number[]]>>(
	toBe<[readonly number[]]>(),
)
expectType<QueryParamTypes<typeof fts, `select ts_headline($1, body, to_tsquery('a')) as h from d`, [string]>>(
	toBe<[string]>(),
)
expectType<QueryParamTypes<typeof fts, `select ts_headline(body, to_tsquery('a'), $1) as h from d`, [string]>>(
	toBe<[string]>(),
)
// PGT-61: `!! $1` is a tsquery parameter; a string literal takes the operand type; NULL gives NULL
expectType<QueryParamTypes<typeof fts, `select !! $1 as q from d`, [string]>>(toBe<[string]>())
const _neg = await fts.query(`select !! 'a' as a, !! null as b from d`)
expectType<typeof _neg>(toBe<{ a: string; b: string | null }[]>())

// PGT-62, PGT-59: argument types by the documented signatures (3646)
expectType<Code<GetQueryError<typeof fts, `select numnode(tsv) as x from d`>>>(toBe<3646>())
expectType<Code<GetQueryError<typeof fts, `select tsvector_to_array(to_tsquery('a')) as x from d`>>>(toBe<3646>())
expectType<Code<GetQueryError<typeof fts, `select strip(body) as x from d`>>>(toBe<3646>())
expectType<Code<GetQueryError<typeof fts, `select setweight(tsv, 1) as x from d`>>>(toBe<3646>())

// PGT-63: DEFAULT is accepted for a generated column, any other value stays 3512
const _ins = `insert into d (id, body, tsv, ra) values (1, 'x', default, '{}')`
expectType<Code<GetQueryError<typeof fts, typeof _ins>>>(toBe<null>())
expectType<
	Code<GetQueryError<typeof fts, `insert into d (id, body, tsv, ra) values (1, 'x', to_tsvector('x'), '{}')`>>
>(toBe<3512>())

// PGT-59: `||` between two pgvector types is the wider one (TS string); all 6 mixed pairs
const vec = sqlMigrations({ driver: mockDriver })
	.apply(`create extension vector`)
	.apply(`create table v (a vector(3) not null, h halfvec(3) not null, s sparsevec(3) not null)`)
	.database()
const _cat = await vec.query(
	`select a || h as ah, h || a as ha, a || s as as_, s || a as sa, h || s as hs, s || h as sh from v`,
)
expectType<typeof _cat>(toBe<{ ah: string; ha: string; as_: string; sa: string; hs: string; sh: string }[]>())

// PGT-55: a cast or composite attribute of a pgvector type needs CREATE EXTENSION vector (3660); l2_norm too
const _noExt = sqlMigrations({ driver: mockDriver })
	.apply(`create table n (t text not null, ra real[] not null)`)
	.database()
expectType<Code<GetQueryError<typeof _noExt, `select t::vector as x from n`>>>(toBe<3660>())
expectType<Code<GetQueryError<typeof _noExt, `select ra::halfvec(3) as x from n`>>>(toBe<3660>())
expectType<Code<GetQueryError<typeof _noExt, `select cast(t as sparsevec(5)) as x from n`>>>(toBe<3660>())
expectType<Code<GetQueryError<typeof _noExt, `select ra::vector[] as x from n`>>>(toBe<3660>())
expectType<Code<GetQueryError<typeof _noExt, `select l2_norm(t) as x from n`>>>(toBe<3660>())
const _ct = sqlMigrations({ driver: mockDriver }).apply(`create type tt as (a text)`)
expectType<Code<GetApplyError<typeof _ct, `create type t2 as (a vector(3))`>>>(toBe<3660>())

// PGT-63: a query cannot say DEFAULT, so INSERT … SELECT into a generated column stays 3512; a plain DEFAULT cell is fine
expectType<Code<GetQueryError<typeof fts, `insert into d (id, body, tsv, ra) select 1, 'x', null, '{}'`>>>(toBe<3512>())
const _def = sqlMigrations({ driver: mockDriver })
	.apply(`create table dd (id int primary key, n int default 5, g int generated always as (id + 1) stored)`)
	.database()
expectType<Code<GetQueryError<typeof _def, `insert into dd (id, n, g) values (1, default, default)`>>>(toBe<null>())
expectType<Code<GetQueryError<typeof _def, `insert into dd (id, g) values (1, 2)`>>>(toBe<3512>())

// PGT-59: hamming_distance takes bit strings (3646)
expectType<Code<GetQueryError<typeof vec, `select hamming_distance(a, a) as x from v`>>>(toBe<3646>())
