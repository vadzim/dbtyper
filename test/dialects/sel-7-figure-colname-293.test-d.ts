// #293, Check SEL-7 (verification/select.md @ dbtyper-spec 370157e): an unaliased item is named as PostgreSQL's
// FigureColname names it: EXISTS -> exists, ARRAY -> array, a scalar subquery -> its column's name, CASE -> its ELSE
// result's name or `case`; only an item named `?column?` needs an alias in a list of several items (3402).
// SEL-Q11 A: a cast of an unnamed operand stays `?column?`. SQLite keys by the expression text (SQLT-28).
import { sqlMigrations, type GetQueryError } from "../../src/core/sql-database.ts"
import type { DbtyperError } from "../../src/dbtyper-error.ts"
import { postgresSqlDriver } from "../../src/postgres/index.ts"
import { sqliteDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

type Code<E> = E extends DbtyperError<infer C, string> ? C : E

const schema = `create table users (id integer primary key, name text); create table orders (id integer primary key);
create table kv (key text primary key, value text);`
const db = sqlMigrations({ driver: postgresSqlDriver({ sql: undefined as never }) })
	.apply(schema)
	.database()

// --- Check SEL-7 ------------------------------------------------------------------------------------------------------
const _r1 = await db.query(`select 1 from users`)
expectType<typeof _r1>(toBe<{ "?column?": number }[]>())
expectType<Code<GetQueryError<typeof db, `select 1, 2 from users`>>>(toBe<3402>())
const _r2 = await db.query(`select exists (select 1 from orders)`)
expectType<typeof _r2>(toBe<{ exists: boolean }[]>())
const _r3 = await db.query(`select (select name from users limit 1)`)
expectType<typeof _r3>(toBe<{ name: string | null }[]>())
const _r4 = await db.query(`select array[1, 2]`)
expectType<typeof _r4>(toBe<{ array: readonly number[] }[]>())
const _r5 = await db.query(`select case when true then 1 end`)
expectType<typeof _r5>(toBe<{ case: number | null }[]>())
const _r6 = await db.query(`select case when id > 1 then 'x' else name end from users`)
expectType<typeof _r6>(toBe<{ name: string | null }[]>())
const _r7 = await db.query(`select id, exists (select 1 from orders) from users`)
expectType<typeof _r7>(toBe<{ id: number; exists: boolean }[]>())
expectType<Code<GetQueryError<typeof db, `select id, id + 1 from users`>>>(toBe<3402>())

// SEL-7: ARRAY(…), RETURNING, and CASE with an unnamed ELSE
const _r8 = await db.query(`select array(select id from orders)`)
expectType<typeof _r8>(toBe<{ array: readonly number[] }[]>())
const _r9 = await db.query(`insert into kv (key, value) values ('a', 'b') returning (select name from users limit 1)`)
expectType<typeof _r9>(toBe<{ name: string | null }[]>())
const _r10 = await db.query(`select case when true then 1 else 2 end`)
expectType<typeof _r10>(toBe<{ case: number }[]>())
// SEL-Q11 A: `1::int` stays `?column?`
const _r11 = await db.query(`select 1::int`)
expectType<typeof _r11>(toBe<{ "?column?": number }[]>())

// SQLT-28: SQLite keys an unaliased expression by its text
const lt = sqlMigrations({ driver: sqliteDriver }).apply(schema).database()
const _s1 = await lt.query(`select exists (select 1 from orders)`)
expectType<typeof _s1>(toBe<{ "exists (select 1 from orders)": number }[]>())
