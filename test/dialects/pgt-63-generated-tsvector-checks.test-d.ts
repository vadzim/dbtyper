// Check lines PGT-63 of verification/postgres.md (spec 3eae3a3), written from the Checks (METHOD §6.5, test-first,
// #380). Un-skipped by #378.
import { sqlMigrations, type GetApplyError, type GetQueryError } from "../../src/core/sql-database.ts"
import type { DbtyperError } from "../../src/dbtyper-error.ts"
import { mockDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe, type Matches } from "../test-utils/type-test-utils.ts"

type Code<E> = E extends DbtyperError<infer C, string> ? C : E
type Msg<E> = E extends DbtyperError<number, infer M> ? M : never

const migrations = sqlMigrations({ driver: mockDriver })
	.apply(`create extension if not exists vector`)
	.apply(
		`create table items (id int primary key, body text not null, note text, embedding vector(3) not null, half halfvec(3), sparse sparsevec(5), bits bit(3) not null, tsv tsvector generated always as (to_tsvector('english', body)) stored)`,
	)
const db = migrations.database()

// PGT-63: reads as string, nullable (no NOT NULL)
const _t = await db.query(`select tsv from items`)
expectType<typeof _t>(toBe<{ tsv: string | null }[]>())

// PGT-63: not writable (CORE-18)
expectType<
	Code<
		GetQueryError<
			typeof db,
			`insert into items (id, body, embedding, bits, tsv) values (1, 'a', '[1,2,3]', '000', '')`
		>
	>
>(toBe<3512>())

// PGT-63: an unknown column in the expression is 2300
type Unknown = GetApplyError<
	typeof migrations,
	`alter table items add column t2 tsvector generated always as (to_tsvector('english', ghost)) stored`
>
expectType<Code<Unknown>>(toBe<2300>())
expectType<Matches<Msg<Unknown>, `Unknown column ghost${string}`>>(toBe<true>())

// PGT-63: an expression that is not tsvector is 2507 (as CORE-16 for DEFAULT)
expectType<
	Code<
		GetApplyError<
			typeof migrations,
			`alter table items add column t3 tsvector generated always as (length(body)) stored`
		>
	>
>(toBe<2507>())
