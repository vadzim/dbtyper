// RUN-51, P-11 (#327): SQL whose type is a template with a `${string}` or `${number}` hole is `2120` in query, stream and
// apply, never parsed and never silently typed. A template whose holes are all literal types stays typed.
// Probes P5, P6, P10, P11, P23, Q1, Q2 of the interpolated-identifiers spike (2026-12-10).
import {
	sqlMigrations,
	type GetApplyError,
	type GetQueryError,
	type GetStreamError,
} from "../../src/core/sql-database.ts"
import { postgresSqlDriver } from "../../src/postgres/index.ts"
import { betterSqlite3Driver } from "../../src/sqlite/index.ts"
import type { ParsedSql, RequireLiteralSql } from "../../src/core/sql-query-types.ts"
import { expectType, toBe, type IsAny } from "../test-utils/type-test-utils.ts"

type E2120 =
	"error [dbtyper:2120]: SQL must be a string literal to be type-checked; for SQL built at run time use queryUntyped or streamUntyped"

const driver = () => postgresSqlDriver({ sql: undefined as never })
const db = sqlMigrations({ driver: driver() })
	.apply(
		`create schema app; create table app.checkpoints (id integer not null, note text);
		create schema a; create table a.t (id integer not null, x text not null);
		create schema b; create table b.t (id integer not null, x integer);`,
	)
	.database()

declare const schemaStr: string
declare const n: number
declare const ab: "a" | "b"

// RUN-51: every hole kind is 2120; a literal (and a union of literals) passes through
expectType<RequireLiteralSql<`select id from ${string}.t`>>(toBe<E2120>())
expectType<RequireLiteralSql<`select id from a.t limit ${number}`>>(toBe<E2120>())
expectType<RequireLiteralSql<`select id from a.t limit ${bigint}`>>(toBe<E2120>())
expectType<RequireLiteralSql<`select id from a.t` | `select id from ${string}`>>(toBe<E2120>())
expectType<RequireLiteralSql<"select id from a.t" | "select id from b.t">>(
	toBe<"select id from a.t" | "select id from b.t">(),
)
expectType<RequireLiteralSql<"">>(toBe<"">())
// RUN-51: SQL with a hole is never parsed: the parser sees plain `string`
expectType<ParsedSql<`select id from ${string}.t`>>(toBe<string>())
expectType<ParsedSql<"select id from a.t">>(toBe<"select id from a.t">())

type Code<E> = E extends { __sql_parser_error_code__: infer C } ? C : null
// RUN-51: the error helpers give the code too (P5, P23, Q1 shapes, stream)
expectType<Code<GetQueryError<typeof db, `select id, note from ${string}.checkpoints`>>>(toBe<2120>())
expectType<Code<GetQueryError<typeof db, `select id from app.checkpoints limit ${number}`>>>(toBe<2120>())
expectType<Code<GetStreamError<typeof db, `select id from ${string}.checkpoints`>>>(toBe<2120>())
const _mig = sqlMigrations({ driver: driver() })
expectType<Code<GetApplyError<typeof _mig, `create table ${string}.c2 (id integer);`>>>(toBe<2120>())
expectType<GetApplyError<typeof _mig, `create table c2 (id integer);`>>(toBe<null>())

// RUN-51, P5: inline `${string}` schema was `2207 Unknown schema or table  in FROM` (empty name)
// @ts-expect-error RUN-51 P5
await db.query(`select id, note from ${schemaStr}.checkpoints`)
// RUN-51, P6: the same SQL stored in a const first
const sql6 = `select id, note from ${schemaStr}.checkpoints`
// @ts-expect-error RUN-51 P6
await db.query(sql6)
// RUN-51, P10: a function parameter `s = "app"` (langgraph's shape) widens to `string`
async function p10(s = "app") {
	// @ts-expect-error RUN-51 P10
	return db.query(`select id from ${s}.checkpoints`)
}
void p10
// RUN-51, P11: an object without `as const` widens its property to `string` (was `1121`)
const T11 = { checkpoints: `app.checkpoints` }
// @ts-expect-error RUN-51 P11
await db.query(`select id from ${T11.checkpoints}`)
// RUN-51, P23: a `${number}` hole (was `2300 Unknown column ${number} in LIMIT`)
// @ts-expect-error RUN-51 P23
await db.query(`select id from app.checkpoints limit ${n}`)
// RUN-51: with parameters, and stream
// @ts-expect-error RUN-51
await db.query(`select id from ${schemaStr}.checkpoints where id = :id`, { id: 1 })
// @ts-expect-error RUN-51
await db.stream(`select id from ${schemaStr}.checkpoints`)
// RUN-51: plain `string` in stream is 2120 too (was 3501 "requires a row-returning statement")
expectType<Code<GetStreamError<typeof db, string>>>(toBe<2120>())
expectType<Code<GetQueryError<typeof db, string>>>(toBe<2120>())
// RUN-51: with parameters, a `${bigint}` hole, a branded hole, a union of a literal and a hole
expectType<Code<GetQueryError<typeof db, `select id from ${string}.checkpoints where id = :id`, { id: 1 }>>>(
	toBe<2120>(),
)
expectType<Code<GetStreamError<typeof db, `select id from ${string}.checkpoints where id = :id`, { id: 1 }>>>(
	toBe<2120>(),
)
expectType<Code<GetQueryError<typeof db, `select id from app.checkpoints limit ${bigint}`>>>(toBe<2120>())
expectType<Code<GetQueryError<typeof db, `select id from ${string & { __brand: 1 }}.checkpoints`>>>(toBe<2120>())
// a union is checked member by member: the holed member is 2120, so the call is an error
expectType<Code<GetQueryError<typeof db, "select id from app.checkpoints" | `select id from ${string}.t`>>>(
	toBe<2120 | null>(),
)
declare const either: "select id from app.checkpoints" | `select id from ${string}.t`
// @ts-expect-error RUN-51
await db.query(either)

// RUN-51, P-11, Q1/Q2: a `string` hole in the migration is 2120 too, and adds nothing to the schema, so a query with a
// hole (the same variable or another one) can never be typed against it
declare const s1: string
const withHole = sqlMigrations({ driver: driver() })
	// @ts-expect-error RUN-51 Q1
	.apply(`create schema ${s1}; create table ${s1}.c2 (id integer not null, note text);`)
	.apply(`create table c3 (id integer not null);`)
	.database()
// @ts-expect-error RUN-51 Q1
await withHole.query(`select id, note from ${s1}.c2`)
declare const s2: string
// @ts-expect-error RUN-51 Q2
await withHole.query(`select id from ${s2}.c2`)
// P-11: the holed migration added no table
// @ts-expect-error P-11 Q1
await withHole.query(`select id from c2`)
const _c3 = await withHole.query(`select id from c3`)
expectType<typeof _c3>(toBe<{ id: number }[]>())

// RUN-51, SQLite too
const lite = sqlMigrations({ driver: betterSqlite3Driver(undefined as never) })
	.apply(`create table t (id integer not null);`)
	.database()
// @ts-expect-error RUN-51
await lite.query(`select id from ${schemaStr}`)

// Literal holes stay typed (P1, P7): the template is a literal type
const schema = "app"
const _p1 = await db.query(`select id, note from ${schema}.checkpoints`)
expectType<typeof _p1>(toBe<{ id: number; note: string | null }[]>())
const _p7 = await db.query(`select id, x from ${ab}.t`)
expectType<typeof _p7>(toBe<({ id: number; x: number | null } | { id: number; x: string })[]>())

// RUN-13: queryUntyped takes SQL with a hole
const _u = await db.queryUntyped(`select id from ${schemaStr}.checkpoints`)
expectType<typeof _u extends Array<infer R> ? IsAny<R> : false>(toBe<true>())

// RUN-51 Checks (spec design PR #44), literally
{
	const db = sqlMigrations({ driver: driver() }).apply(`create table users (id text not null);`).database()
	{
		const s = "public" as string
		// @ts-expect-error RUN-51: dbtyper:2120 (not 2207)
		await db.query(`select id from ${s}.users`)
		expectType<Code<GetQueryError<typeof db, `select id from ${typeof s}.users`>>>(toBe<2120>())
	}
	{
		const n = 1 as number
		// @ts-expect-error RUN-51: dbtyper:2120 (not 2300)
		await db.query(`select id from users limit ${n}`)
		expectType<Code<GetQueryError<typeof db, `select id from users limit ${typeof n}`>>>(toBe<2120>())
	}
	{
		const app = "public"
		const _rows = await db.query(`select id from ${app}.users`)
		expectType<typeof _rows>(toBe<{ id: string }[]>())
		expectType<GetQueryError<typeof db, `select id from ${typeof app}.users`>>(toBe<null>())
	}
}

// RUN-51 (#331, langgraphjs trial): a trailing runtime hole was accepted by the harness's check type; it is 2120
// through every public check helper and query()
{
	const db = sqlMigrations({ driver: driver() })
		.apply(`create table public.checkpoints (thread_id text not null);`)
		.database()
	const tail = String(Date.now())
	type Q = `SELECT thread_id FROM public.checkpoints ${string}`
	expectType<Code<GetQueryError<typeof db, Q>>>(toBe<2120>())
	expectType<Code<GetQueryError<typeof db, Q, []>>>(toBe<2120>())
	expectType<Code<GetStreamError<typeof db, Q>>>(toBe<2120>())
	// @ts-expect-error RUN-51 #331
	await db.query(`SELECT thread_id FROM public.checkpoints ${tail}`)
	// @ts-expect-error RUN-51 #331
	await db.stream(`SELECT thread_id FROM public.checkpoints ${tail}`)
}
