// PGT-63 (own tests of #378): CREATE TABLE and a NOT NULL generated tsvector column.
import { sqlMigrations, type GetApplyError } from "../../src/core/sql-database.ts"
import type { DbtyperError } from "../../src/dbtyper-error.ts"
import { mockDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

type Code<E> = E extends DbtyperError<infer C, string> ? C : E

const m = sqlMigrations({ driver: mockDriver }).apply(
	`create table docs (id int primary key, title text not null, tsv tsvector not null generated always as (to_tsvector('simple', title)) stored)`,
)
const _t = await m.database().query(`select tsv from docs`)
expectType<typeof _t>(toBe<{ tsv: string }[]>())

expectType<
	Code<
		GetApplyError<
			typeof m,
			`create table d2 (id int, tsv tsvector generated always as (to_tsvector('simple', ghost)) stored)`
		>
	>
>(toBe<2300>())
expectType<Code<GetApplyError<typeof m, `create table d3 (id int, tsv tsvector generated always as (id + 1) stored)`>>>(
	toBe<2507>(),
)
