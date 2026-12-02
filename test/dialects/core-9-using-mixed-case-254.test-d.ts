// #254: `JOIN … USING (noteId)` names a column the way any column reference does: SQLite matches it
// case-insensitively (SQLT-27), PostgreSQL folds an unquoted name and keeps a quoted one (CORE-9).
import { sqlMigrations, type GetQueryError } from "../../src/core/sql-database.ts"
import type { DbtyperError } from "../../src/dbtyper-error.ts"
import { mockDriver, sqliteMockDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

type Code<E> = E extends DbtyperError<infer C, string> ? C : E

const _lite = sqlMigrations({ driver: sqliteMockDriver })
	.apply(`create table n (noteId text not null primary key, title text)`)
	.apply(`create table r (revId text primary key, noteId text not null)`)
	.database()

const _r1 = await _lite.query(`select n.title from r join n using (noteId)`)
expectType<typeof _r1>(toBe<{ title: string | null }[]>())
const _r2 = await _lite.query(`select title from r join n using (NOTEID)`)
expectType<typeof _r2>(toBe<{ title: string | null }[]>())
const _r3 = await _lite.query(`select noteId, title from r left join n using ("noteId")`)
expectType<typeof _r3>(toBe<{ noteId: string; title: string | null }[]>())
expectType<Code<GetQueryError<typeof _lite, `select title from r join n using (revId)`>>>(toBe<3411>())

const _pg = sqlMigrations({ driver: mockDriver })
	.apply(`create table n ("noteId" text not null primary key, title text, plain int)`)
	.apply(`create table r ("revId" text primary key, "noteId" text not null, plain int)`)
	.database()
const _p1 = await _pg.query(`select n.title from r join n using ("noteId")`)
expectType<typeof _p1>(toBe<{ title: string | null }[]>())
const _p2 = await _pg.query(`select n.title from r join n using (PLAIN)`)
expectType<typeof _p2>(toBe<{ title: string | null }[]>())
// unquoted noteId folds to noteid, which neither table has
expectType<Code<GetQueryError<typeof _pg, `select n.title from r join n using (noteId)`>>>(toBe<3411>())
