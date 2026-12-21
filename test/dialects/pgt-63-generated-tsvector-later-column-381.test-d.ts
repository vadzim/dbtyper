// PGT-63 (own tests of #381): a generated tsvector expression sees the columns declared after it.
import { sqlMigrations, type GetApplyError } from "../../src/core/sql-database.ts"
import type { DbtyperError } from "../../src/dbtyper-error.ts"
import { mockDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

type Code<E> = E extends DbtyperError<infer C, string> ? C : E

const m = sqlMigrations({ driver: mockDriver }).apply(
	`create table t (v tsvector generated always as (to_tsvector(b)) stored, b text)`,
)
const _t = await m.database().query(`select v, b from t`)
expectType<typeof _t>(toBe<{ v: string | null; b: string | null }[]>())

expectType<
	Code<
		GetApplyError<typeof m, `create table t2 (v tsvector generated always as (to_tsvector(ghost)) stored, b text)`>
	>
>(toBe<2300>())
expectType<Code<GetApplyError<typeof m, `create table t3 (v tsvector generated always as (n + 1) stored, n int)`>>>(
	toBe<2507>(),
)
