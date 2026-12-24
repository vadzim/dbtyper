// Check lines PGT-57, PGT-58, PGT-59, the pgvector literal Check of PGT-16 and the PGT-64 `l2_distance` hint Check of
// verification/postgres.md (spec 3eae3a3), written from the Checks (METHOD §6.5, test-first, #380). Un-skipped by #379.
import { sqlMigrations, type GetQueryError } from "../../src/core/sql-database.ts"
import type { DbtyperError } from "../../src/dbtyper-error.ts"
import type { QueryParamTypes } from "../test-utils/query-param-types.ts"
import { mockDriver, sqliteDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

type Err<E> = E extends DbtyperError<infer C, infer M> ? [C, M] : E
type Code<E> = E extends DbtyperError<infer C, string> ? C : E
type Msg<E> = E extends DbtyperError<number, infer M> ? M : never

const db = sqlMigrations({ driver: mockDriver })
	.apply(`create extension if not exists vector`)
	.apply(
		`create table items (id int primary key, body text not null, note text, embedding vector(3) not null, half halfvec(3), sparse sparsevec(5), bits bit(3) not null, tsv tsvector generated always as (to_tsvector('english', body)) stored)`,
	)
	.database()

// PGT-57
const _a = await db.query(
	`select embedding <-> '[1,1,1]' as a, embedding <#> '[1,1,1]' as b, embedding <=> '[1,1,1]' as c, embedding <+> '[1,1,1]' as d, bits <~> '111' as e, bits <%> '111' as f from items`,
)
expectType<typeof _a>(toBe<{ a: number; b: number; c: number; d: number; e: number; f: number }[]>())
const _b = await db.query(`select half <=> embedding as d from items`)
expectType<typeof _b>(toBe<{ d: number | null }[]>())
expectType<Err<GetQueryError<typeof db, `select embedding <=> body as d from items`>>>(
	toBe<[3661, "Operator <=> does not take vector and text"]>(),
)
const _c = await db.query(`select id from items order by embedding <=> '[1,2,3]' limit 5`)
expectType<typeof _c>(toBe<{ id: number }[]>())

// PGT-58
const scoreSql = `select id, 1 - (embedding <=> $1) as score from items where embedding <=> $1 <= $2 order by embedding <=> $1 limit 5`
expectType<QueryParamTypes<typeof db, typeof scoreSql, [string, number]>>(toBe<[string, number]>())
const _d = await db.query(scoreSql, ["[1,2,3]", 1])
expectType<typeof _d>(toBe<{ id: number; score: number }[]>())
expectType<
	QueryParamTypes<
		typeof db,
		`insert into items (id, body, embedding, bits) values (:id, :body, :e, '000')`,
		{ id: 1; body: "a"; e: "[1,2,3]" }
	>
>(toBe<{ id: number; body: string; e: string }>())
expectType<QueryParamTypes<typeof db, `select min(embedding <=> $1::vector) as m from items`, [string]>>(
	toBe<[string]>(),
)
const _e = await db.query(`select min(embedding <=> $1::vector) as m from items`, ["[1,2,3]"])
expectType<typeof _e>(toBe<{ m: number | null }[]>())
// a number[] is 2509 (postgres.js sends it as a PostgreSQL array literal)
expectType<Code<GetQueryError<typeof db, `select id from items where embedding <-> $1 < 1`, [number[]]>>>(toBe<2509>())

// PGT-59
const _f = await db.query(
	`select embedding + embedding as a, embedding * '[2,2,2]' as b, vector_dims(embedding) as c, cosine_distance(embedding, '[1,1,1]') as d, l2_normalize(embedding) as e, binary_quantize(embedding) as f, embedding::real[] as g from items`,
)
expectType<typeof _f>(
	toBe<{ a: string; b: string; c: number; d: number; e: string; f: string; g: readonly number[] }[]>(),
)
const _g = await db.query(`select avg(embedding) as a from items`)
expectType<typeof _g>(toBe<{ a: string | null }[]>())
const _h = await db.query(
	`select l2_distance(embedding, '[1,1,1]') as a, inner_product(embedding, '[1,1,1]') as b, l1_distance(half, half) as c, vector_norm(embedding) as d, l2_norm(half) as e, hamming_distance(bits, '111') as f, jaccard_distance(bits, '111') as g, subvector(embedding, 1, 2) as h, sum(embedding) over () as i, array[1,2,3]::vector as j, embedding - embedding as k, embedding || embedding as l from items`,
)
expectType<typeof _h>(
	toBe<
		{
			a: number
			b: number
			c: number | null
			d: number
			e: number | null
			f: number
			g: number
			h: string
			i: string | null
			j: string
			k: string
			l: string
		}[]
	>(),
)

// PGT-16: an untyped literal against a pgvector column and a tsvector expression
const _i = await db.query(
	`select id from items where embedding = '[1,2,3]' and to_tsvector('english', body) @@ 'a & b'`,
)
expectType<typeof _i>(toBe<{ id: number }[]>())

// PGT-64 (SQLite): a pgvector function is 3619 with the hint "pgvector is a PostgreSQL extension"
const _lite = sqlMigrations({ driver: sqliteDriver }).apply(`create table t (id integer, body text)`).database()
expectType<Code<GetQueryError<typeof _lite, `select l2_distance(body, body) as d from t`>>>(toBe<3619>())
expectType<
	Msg<
		GetQueryError<typeof _lite, `select l2_distance(body, body) as d from t`>
	> extends `${string}pgvector is a PostgreSQL extension${string}`
		? true
		: false
>(toBe<true>())
