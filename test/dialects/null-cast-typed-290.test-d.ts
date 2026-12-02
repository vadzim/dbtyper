// #290: `NULL::T` / `CAST(NULL AS T)` is a NULL of type T (nullable T), not the type `null`, so stub view columns
// (`NULL::bigint AS hits`, as sqlc projects declare pg_stat_* views) are typed and take part in arithmetic.
import { sqlMigrations } from "../../src/core/sql-database.ts"
import { postgresSqlDriver } from "../../src/postgres/index.ts"
import { sqliteDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

const db = sqlMigrations({ driver: postgresSqlDriver({ sql: undefined as never }) })
	.apply(`create type mood as enum ('a', 'b'); create domain pos as integer check (value > 0);`)
	.apply(`create view sv as select NULL::bigint as hits, NULL::text as nm where false;`)
	.database()

const _r1 = await db.query(
	`select NULL::bigint as n, cast(null as text) as t, null::int[] as a, null::mood as m, null::pos as p, null as z`,
)
expectType<typeof _r1>(
	toBe<
		{
			n: string | null
			t: string | null
			a: readonly number[] | null
			m: "a" | "b" | null
			p: number | null
			z: null
		}[]
	>(),
)
const _r2 = await db.query(`select hits, nm from sv`)
expectType<typeof _r2>(toBe<{ hits: string | null; nm: string | null }[]>())
const _r3 = await db.query(`select hits + 1 as h from sv`)
expectType<typeof _r3>(toBe<{ h: string | null }[]>())
const _r4 = await db.query(`select coalesce(null::int, 1) as c`)
expectType<typeof _r4>(toBe<{ c: number }[]>())

const lt = sqlMigrations({ driver: sqliteDriver }).apply(`create table t (id integer primary key);`).database()
const _s1 = await lt.query(`select cast(null as integer) as n`)
expectType<typeof _s1>(toBe<{ n: number | null }[]>())
