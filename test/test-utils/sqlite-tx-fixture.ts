// Fixture of the #351 SQLite transaction tests (RUN-26…RUN-39): a real file database with a second connection, through
// both drivers, better-sqlite3 and node:sqlite.
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { after } from "node:test"
import { DatabaseSync } from "node:sqlite"
import BetterSqlite3Database from "better-sqlite3"
import * as z from "zod"

import { sqlMigrations, type Queryable } from "../../src/index.ts"
import { betterSqlite3Driver, nodeSqliteDriver, type SqliteSqlDriver } from "../../src/sqlite/index.ts"

export type Raw = {
	exec(sql: string): void
	prepare(sql: string): { all(): unknown[] }
	close(): void
}
const BetterSqlite3 = BetterSqlite3Database as unknown as new (path: string) => Raw

export const ddl = `create table users (id integer primary key, name text not null);`
export const ins = <N extends string>(name: N) => `insert into users (name) values ('${name}');` as const
export const ENDED = "dbtyper: the transaction has already ended"
export const INSIDE = "dbtyper: the database was used inside its own transaction; use the transaction object instead"
export const Count = z.array(z.object({ n: z.number() }))

const chain = (driver: SqliteSqlDriver) => sqlMigrations({ driver }).apply(ddl).database()
export type Db = ReturnType<typeof chain>

/** `failRollback`: the handle throws on a plain ROLLBACK, as a connection that broke would (RUN-30). */
function failing<H extends Raw>(handle: H): H {
	const bad = (sql: unknown) => typeof sql === "string" && /^\s*rollback\s*;?\s*$/i.test(sql)
	return new Proxy(handle, {
		get(target, key) {
			const value: unknown = Reflect.get(target, key, target)
			if (typeof value !== "function") return value
			if ((key === "exec" || key === "prepare") && typeof key === "string") {
				return (sql: unknown, ...rest: unknown[]): unknown => {
					if (bad(sql)) throw new Error("rollback failed")
					return value.call(target, sql, ...rest) as unknown
				}
			}
			return value.bind(target) as unknown
		},
	})
}

export type Open = { db: Db; other: Raw; close(): void }
export type Opener = (file: string, failRollback: boolean) => Open

function opener(make: (file: string) => Raw, drive: (h: never) => SqliteSqlDriver): Opener {
	return (file, failRollback) => {
		const main = make(file)
		main.exec("pragma busy_timeout = 0")
		main.exec(ddl)
		const other = make(file)
		other.exec("pragma busy_timeout = 0")
		const db = chain(drive((failRollback ? failing(main) : main) as never))
		return {
			db,
			other,
			close() {
				other.close()
				main.close()
			},
		}
	}
}

export const drivers: Array<[string, Opener]> = [
	[
		"better-sqlite3",
		opener(
			f => new BetterSqlite3(f),
			h => betterSqlite3Driver(h),
		),
	],
	[
		"node:sqlite",
		opener(
			f => new DatabaseSync(f) as unknown as Raw,
			h => nodeSqliteDriver(h),
		),
	],
]

const dirs: string[] = []
after(async () => {
	await Promise.all(dirs.map(d => rm(d, { recursive: true, force: true })))
})
export async function fresh(open: Opener, failRollback = false) {
	const dir = await mkdtemp(join(tmpdir(), "dbtyper-351-"))
	dirs.push(dir)
	return open(join(dir, "t.db"), failRollback)
}

export const names = async (q: Queryable<Db>) => (await q.query("select name from users order by id;")).map(r => r.name)
export const countOf = (raw: Raw) => Count.parse(raw.prepare("select count(*) as n from users").all())[0]?.n
