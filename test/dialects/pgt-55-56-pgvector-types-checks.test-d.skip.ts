// Check lines PGT-55, PGT-56 (type level), the pgvector Check of PGT-21 and the PGT-64 type-name affinity Check of
// verification/postgres.md (spec 3eae3a3), written from the Checks (METHOD §6.5, test-first, #380). Un-skipped by #376.
import { sqlMigrations, type GetApplyError, type GetQueryError } from "../../src/core/sql-database.ts"
import type { DbtyperError } from "../../src/dbtyper-error.ts"
import { mockDriver, sqliteDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

type Err<E> = E extends DbtyperError<infer C, infer M> ? [C, M] : E
type Code<E> = E extends DbtyperError<infer C, string> ? C : E

const migration1 = `create extension if not exists vector`
const migration2 = `create table items (id int primary key, body text not null, note text, embedding vector(3) not null, half halfvec(3), sparse sparsevec(5), bits bit(3) not null, tsv tsvector generated always as (to_tsvector('english', body)) stored)`

// PGT-55: the chain with migration 1 and 2 applies with no error
const db = sqlMigrations({ driver: mockDriver }).apply(migration1).apply(migration2).database()
const _id = await db.query(`select id from items`)
expectType<typeof _id>(toBe<{ id: number }[]>())

// PGT-55: only migration 2 (no `create extension`) → 3660
const _noExt = sqlMigrations({ driver: mockDriver })
expectType<Err<GetApplyError<typeof _noExt, typeof migration2>>>(
	toBe<[3660, "vector comes from the pgvector extension; add CREATE EXTENSION vector to an earlier migration"]>(),
)

// PGT-55: `create extension vector with schema extensions` then migration 2 applies with no error
const withSchema = sqlMigrations({ driver: mockDriver })
	.apply(`create extension vector with schema extensions`)
	.apply(migration2)
	.database()
const _ws = await withSchema.query(`select id from items`)
expectType<typeof _ws>(toBe<{ id: number }[]>())

// PGT-55: a chain with `create table t (id int)` only: a pgvector function is 3660
const _plain = sqlMigrations({ driver: mockDriver }).apply(`create table t (id int)`).database()
expectType<Code<GetQueryError<typeof _plain, `select l2_distance('[1]', '[2]') as d`>>>(toBe<3660>())

// PGT-56: vector, halfvec, sparsevec → string; bit(n) → string
const _v = await db.query(`select embedding, half, sparse, bits from items`)
expectType<typeof _v>(toBe<{ embedding: string; half: string | null; sparse: string | null; bits: string }[]>())

// PGT-21: the index methods and options of pgvector and full-text search are skipped
const indexed = sqlMigrations({ driver: mockDriver })
	.apply(migration1)
	.apply(migration2)
	.apply(`create index on items using hnsw (embedding vector_cosine_ops) with (m = 16, ef_construction = 64)`)
	.apply(`create index on items using ivfflat (embedding vector_l2_ops) with (lists = 100)`)
	.apply(`create index on items using gin (tsv)`)
	.apply(`create index on items using gin (to_tsvector('english', body))`)
	.database()
const _ix = await indexed.query(`select id from items`)
expectType<typeof _ix>(toBe<{ id: number }[]>())

// PGT-64 (type names): with a SQLite driver, `create table v (e vector(3), q tsquery)` applies and the columns
// have NUMERIC affinity (SQLT-6)
const _litedb = sqlMigrations({ driver: sqliteDriver }).apply(`create table v (e vector(3), q tsquery)`).database()
const _lite = await _litedb.query(`select e, q from v`)
expectType<typeof _lite>(toBe<{ e: number | string | null; q: number | string | null }[]>())
