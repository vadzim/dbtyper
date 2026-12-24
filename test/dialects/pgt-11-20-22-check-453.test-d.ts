// PGT-11, PGT-20, PGT-22 Checks (#453), PostgreSQL.
import { sqlMigrations, type GetQueryError } from "../../src/core/sql-database.ts"
import type { JsonValue } from "../../src/index.ts"
import { mockDriver } from "../test-utils/test-databases.ts"
import { type ErrorCode, type ErrorMessage } from "../test-utils/error-test-utils.ts"
import { expectType, toBe, type Matches } from "../test-utils/type-test-utils.ts"

const base = sqlMigrations({ driver: mockDriver })

// JsonValue is recursive: expectType would be too deep, so the two types are compared by mutual assignability
type Same<A, B> = Matches<A, B> extends true ? Matches<B, A> : false

// PGT-11: `create table t (j jsonb, k json)` → `select j, k from t` is `{ j: JsonValue | null; k: JsonValue | null }[]`
const d11 = base.apply(`create table t (j jsonb, k json)`).database()
const _r11 = await d11.query(`select j, k from t`)
expectType<Same<typeof _r11, Array<{ j: JsonValue | null; k: JsonValue | null }>>>(toBe<true>())

// PGT-20: `create table t (a text); create or replace view v as select a from t; create materialized view m as select a from t;`
// → `select a from v` and `select a from m` are `{ a: string | null }[]`
const d20 = base
	.apply(
		`create table t (a text); create or replace view v as select a from t; create materialized view m as select a from t;`,
	)
	.database()
const _v20 = await d20.query(`select a from v`)
expectType<typeof _v20>(toBe<Array<{ a: string | null }>>())
const _m20 = await d20.query(`select a from m`)
expectType<typeof _m20>(toBe<Array<{ a: string | null }>>())
// PGT-20: after `drop materialized view m`, `select a from m` is a compile error
const d20b = base
	.apply(
		`create table t (a text); create or replace view v as select a from t; create materialized view m as select a from t;`,
	)
	.apply(`drop materialized view m`)
	.database()
expectType<ErrorCode<GetQueryError<typeof d20b, `select a from m`>>>(toBe<2200>())
expectType<ErrorMessage<GetQueryError<typeof d20b, `select a from m`>>>(toBe<"Unknown table m in FROM">())
const _v20b = await d20b.query(`select a from v`)
expectType<typeof _v20b>(toBe<Array<{ a: string | null }>>())

// PGT-22: `create domain pos as integer not null check (value > 0); create table t (p pos, q integer);`
// → `select p from t` is `{ p: number }[]`
const d22 = base
	.apply(`create domain pos as integer not null check (value > 0); create table t (p pos, q integer);`)
	.database()
const _p22 = await d22.query(`select p from t`)
expectType<typeof _p22>(toBe<Array<{ p: number }>>())
// PGT-22: `drop domain pos cascade` → `select p from t` is a compile error and `select q from t` still types
const d22b = base
	.apply(`create domain pos as integer not null check (value > 0); create table t (p pos, q integer);`)
	.apply(`drop domain pos cascade`)
	.database()
expectType<ErrorCode<GetQueryError<typeof d22b, `select p from t`>>>(toBe<2300>())
expectType<ErrorMessage<GetQueryError<typeof d22b, `select p from t`>>>(toBe<"Unknown column p in SELECT list">())
const _q22 = await d22b.query(`select q from t`)
expectType<typeof _q22>(toBe<Array<{ q: number | null }>>())
