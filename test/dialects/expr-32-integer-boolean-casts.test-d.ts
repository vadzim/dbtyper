// EXPR-32: casts between integer and boolean are accepted both ways, as in PostgreSQL's cast table; boolean to or from
// smallint, bigint, numeric, real or double precision is 4503 / 4504 naming the canonical type.
import { sqlMigrations, type GetQueryError } from "../../src/core/sql-database.ts"
import type { DbtyperError } from "../../src/dbtyper-error.ts"
import { mockDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

type Code<E> = E extends DbtyperError<infer C, string> ? C : E

const db = sqlMigrations({ driver: mockDriver })
	.apply(
		`create table data (id integer not null, flag boolean not null, big bigint not null, n numeric not null, s smallint not null, f float8 not null)`,
	)
	.database()

// Check EXPR-32
const _ok = await db.query(`select flag::integer as a, id::boolean as b, 1::boolean as c, true::int4 as d from data`)
expectType<typeof _ok>(toBe<{ a: number; b: boolean; c: boolean; d: number }[]>())
const _cast = await db.query(`select cast(flag as int) as a, cast(id as bool) as b from data`)
expectType<typeof _cast>(toBe<{ a: number; b: boolean }[]>())
expectType<GetQueryError<typeof db, `select big::boolean as x from data`>>(
	toBe<DbtyperError<4504, "Cannot cast bigint to boolean">>(),
)
expectType<Code<GetQueryError<typeof db, `select n::boolean as x from data`>>>(toBe<4504>())
expectType<GetQueryError<typeof db, `select s::boolean as x from data`>>(
	toBe<DbtyperError<4504, "Cannot cast smallint to boolean">>(),
)
expectType<GetQueryError<typeof db, `select f::boolean as x from data`>>(
	toBe<DbtyperError<4504, "Cannot cast double precision to boolean">>(),
)
expectType<GetQueryError<typeof db, `select flag::int8 as x from data`>>(
	toBe<DbtyperError<4503, "Cannot cast boolean to bigint">>(),
)
expectType<GetQueryError<typeof db, `select flag::bigint as x from data`>>(
	toBe<DbtyperError<4503, "Cannot cast boolean to bigint">>(),
)
expectType<GetQueryError<typeof db, `select flag::float8 as x from data`>>(
	toBe<DbtyperError<4503, "Cannot cast boolean to double precision">>(),
)
expectType<GetQueryError<typeof db, `select flag::numeric as x from data`>>(
	toBe<DbtyperError<4503, "Cannot cast boolean to numeric">>(),
)
const _uuid = await db.query(`select id::uuid from data`)
expectType<typeof _uuid>(toBe<{ id: string }[]>())
