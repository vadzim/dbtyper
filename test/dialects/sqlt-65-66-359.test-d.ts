// #359 Checks SQLT-65 and SQLT-66 (verification/sqlite.md): SQLite conditions take integer-class values; a bare column in a grouped SELECT.
import { sqlMigrations, type GetApplyError, type GetQueryError } from "../../src/core/sql-database.ts"
import type { DbtyperError } from "../../src/dbtyper-error.ts"
import { sqliteMockDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

const mig = sqlMigrations({ driver: sqliteMockDriver }).apply(
	`create table f (id integer primary key, on_ boolean not null, price decimal(10,2), untyped_col);
	 create table users (id integer primary key, name text not null, email text not null, score real);`,
)
const lite = mig.database()
type Lite<S extends string> = GetQueryError<typeof lite, S>
type Is<E, C extends number> = E extends DbtyperError<C, string> ? true : false

// Check SQLT-65: integer-class values are accepted
const _boolCol = await lite.query("select id from f where on_")
expectType<typeof _boolCol>(toBe<{ id: number }[]>())
expectType<Lite<"select id from f where 1 and not id">>(toBe<null>())
const _case = await lite.query("select case when id then 'y' else 'n' end as c from f")
expectType<typeof _case>(toBe<{ c: string }[]>())
expectType<GetApplyError<typeof mig, "insert into f (on_) values (true), (0), (1)">>(toBe<null>())
const _cast = await lite.query("select cast(on_ as integer) as i from f")
expectType<typeof _cast>(toBe<{ i: number }[]>())

// Check SQLT-65: everything else is the condition's error
expectType<Is<Lite<"select id from users where name">, 2600>>(toBe<true>())
expectType<Is<Lite<"select id from users where not name">, 2602>>(toBe<true>())
expectType<Is<Lite<"select id from users where score">, 2600>>(toBe<true>())
expectType<Is<Lite<"select id from f where price">, 2600>>(toBe<true>())
expectType<Is<Lite<"select id from f where untyped_col">, 2600>>(toBe<true>())

// Check SQLT-66: a bare column in a grouped SELECT is accepted
const _grouped = await lite.query("select name, count(*) as c from users group by email")
expectType<typeof _grouped>(toBe<{ name: string; c: number }[]>())
const _max = await lite.query("select name, max(score) as m from users group by email")
expectType<typeof _max>(toBe<{ name: string; m: number | null }[]>())
