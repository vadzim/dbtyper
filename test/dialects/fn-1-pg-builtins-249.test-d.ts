// #249: common PostgreSQL built-ins in the function catalog (FN-1 was `dbtyper:3619`; PGT-27…PGT-32 row grammar).
// SPEC-Q FN-26: no FN line names these; PostgreSQL's documented signatures are the rows.
import { sqlMigrations, type GetQueryError } from "../../src/core/sql-database.ts"
import type { DbtyperError } from "../../src/dbtyper-error.ts"
import type { JsonValue } from "../../src/postgres/postgres-type-map.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"
import { mockDriver } from "../test-utils/test-databases.ts"

/** `JsonValue` is recursive: compared by assignability, as in pgt-23-34. */
type IsJson<T> = [T] extends [JsonValue] ? ([JsonValue] extends [T] ? true : false) : false
type Code<E> = E extends DbtyperError<infer C, string> ? C : E

const db = sqlMigrations({ driver: mockDriver })
	.apply(`create table t (id int primary key, data jsonb not null);`)
	.database()

const _r1 = await db.query(`select nextval('s') as x`)
expectType<typeof _r1>(toBe<{ x: string }[]>())
const _r2 = await db.query(`select version() as v, current_schema() as s, current_setting('server_version_num') as n`)
expectType<typeof _r2>(toBe<{ v: string; s: string; n: string }[]>())
const _r3 = await db.query(`select jsonb_array_elements(data) as x from t`)
expectType<IsJson<(typeof _r3)[number]["x"]>>(toBe<true>())
const _r4 = await db.query(`select jsonb_path_exists(data, '$.a') as x from t`)
expectType<typeof _r4>(toBe<{ x: boolean }[]>())
const _r5 = await db.query(`select pg_advisory_xact_lock(1) as l`)
expectType<typeof _r5>(toBe<{ l: string }[]>())

// the argument of an advisory lock is typed bigint, so `$1` no longer gives 2405
await db.query(`select pg_advisory_xact_lock($1)`, [1])
await db.query(`select pg_try_advisory_lock($1) as ok`, [BigInt(1)])

// FN-1 still holds for a function that is not in the catalog
expectType<Code<GetQueryError<typeof db, `select no_such_fn(1) as x`>>>(toBe<3619>())
