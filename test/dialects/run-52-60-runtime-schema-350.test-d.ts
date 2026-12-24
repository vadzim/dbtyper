// #350: RUN-52…RUN-60 type-level Checks (verification/runtime.md): the schema placeholder "$schema" and db.withSchema(name).
import { sqlMigrations, type GetApplyError, type GetQueryError } from "../../src/core/sql-database.ts"
import type { DbtyperError } from "../../src/dbtyper-error.ts"
import { betterSqlite3Driver } from "../../src/sqlite/index.ts"
import { mockDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe, type Matches } from "../test-utils/type-test-utils.ts"
import type BetterSqlite3 from "better-sqlite3"

type Code<E> = E extends DbtyperError<infer C, string> ? C : E
type Message<E> = E extends DbtyperError<number, infer M> ? M : E
type Contains<E, Part extends string> = Matches<Message<E>, `${string}${Part}${string}`>

const ddl = `create schema if not exists "$schema"; create table "$schema".checkpoints (id integer not null, note text);`
const chain = sqlMigrations({ driver: mockDriver }).apply(ddl)
const db = chain.database()
const S = `select id from "$schema".checkpoints` as const

// Check RUN-52: rows and parameters are typed against the placeholder schema
const _r52 = await db.query(`select id, note from "$schema".checkpoints where id = :id`, { id: 1 })
expectType<typeof _r52>(toBe<{ id: number; note: string | null }[]>())
type Nope = GetQueryError<typeof db, `select id from "$schema".nope`>
expectType<Code<Nope>>(toBe<2200>())
expectType<Contains<Nope, "$schema.nope">>(toBe<true>())

// Check RUN-53: withSchema takes any string and returns the same type of database
declare const tenant: string
const _r53 = await db.withSchema(tenant).query(S)
expectType<typeof _r53>(toBe<{ id: number }[]>())
const _r53plain = await db.query(S)
expectType<typeof _r53>(toBe<typeof _r53plain>())
expectType<ReturnType<typeof db.withSchema>>(toBe<typeof db>())
const _r53b = await db.withSchema("a").withSchema("b").query(S)
expectType<typeof _r53b>(toBe<{ id: number }[]>())

// Check RUN-58: "$schema" may only name a schema
const _base = sqlMigrations({ driver: mockDriver })
expectType<Code<GetApplyError<typeof _base, `create table "$schema" (id integer)`>>>(toBe<2223>())
expectType<Message<GetApplyError<typeof _base, `create table "$schema" (id integer)`>>>(
	toBe<`"$schema" is the schema placeholder and may only name a schema`>(),
)
expectType<Code<GetQueryError<typeof db, `select id as "$schema" from "$schema".checkpoints`>>>(toBe<2223>())
expectType<Code<GetApplyError<typeof _base, `create table "$schema".t ("$schema" integer)`>>>(toBe<2223>())
const _withDefault = sqlMigrations({ driver: mockDriver, defaultSchema: "$schema" })
expectType<Code<GetApplyError<typeof _withDefault, `create table t (id integer)`>>>(toBe<2223>())
expectType<GetApplyError<typeof _base, `create schema "$schema"; create table "$schema".t (id integer)`>>(toBe<null>())

// Check RUN-59: withSchema does not exist on a SQLite database
declare const client: BetterSqlite3.Database
const lite = sqlMigrations({ driver: betterSqlite3Driver(client) })
	.apply(`create table checkpoints (id integer not null)`)
	.database()
// @ts-expect-error RUN-59: Property 'withSchema' does not exist
lite.withSchema("x")
