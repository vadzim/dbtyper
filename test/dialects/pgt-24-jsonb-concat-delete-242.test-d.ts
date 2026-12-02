// #242: PostgreSQL jsonb concatenation `jsonb || jsonb` and key deletion `jsonb - text | integer | text[]` are jsonb
// (PGT-24 extended; nullable if either operand is). `jsonb || <text column>` stays text (EXPR-Q6), as PostgreSQL resolves it.
import { sqlMigrations, type GetQueryError } from "../../src/core/sql-database.ts"
import type { DbtyperError } from "../../src/dbtyper-error.ts"
import type { JsonValue } from "../../src/postgres/postgres-type-map.ts"
import { mockDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

type Code<E> = E extends DbtyperError<infer C, string> ? C : E
type Row<T> = T extends readonly (infer R)[] ? R : never
type IsJson<T> = [T] extends [JsonValue] ? ([JsonValue] extends [T] ? true : false) : false
type IsNullableJson<T> = null extends T ? IsJson<Exclude<T, null> | JsonValue> : false

const db = sqlMigrations({ driver: mockDriver })
	.apply(`create table t (id int primary key, data jsonb not null, opt jsonb, js json not null, note text);`)
	.database()

const _r1 = await db.query(
	`select data || '{"a":1}'::jsonb as a, data || '{"b":2}' as b, data - 'k' as c, data - 0 as d, data - array['x', 'y'] as e from t`,
)
expectType<IsJson<Row<typeof _r1>[keyof Row<typeof _r1>]>>(toBe<true>())
expectType<keyof Row<typeof _r1>>(toBe<"a" | "b" | "c" | "d" | "e">())

// nullable if either operand is
const _r2 = await db.query(`select opt || data as a, opt - 'k' as b, data || opt as c from t`)
expectType<IsNullableJson<Row<typeof _r2>["a"]>>(toBe<true>())
expectType<IsNullableJson<Row<typeof _r2>["b"]>>(toBe<true>())
expectType<IsNullableJson<Row<typeof _r2>["c"]>>(toBe<true>())

// UPDATE … SET metadata = metadata || jsonb_build_object(…)
expectType<GetQueryError<typeof db, `update t set data = data || jsonb_build_object('k', 1) where id = 1`>>(
	toBe<null>(),
)
expectType<GetQueryError<typeof db, `update t set data = data - 'k' where id = 1`>>(toBe<null>())

// jsonb || text column is text concatenation (EXPR-Q6)
const _r3 = await db.query(`select data || note as a from t`)
expectType<typeof _r3>(toBe<{ a: string | null }[]>())
// json has no `-` operator
expectType<Code<GetQueryError<typeof db, `select js - 'k' as x from t`>>>(toBe<2501>())
