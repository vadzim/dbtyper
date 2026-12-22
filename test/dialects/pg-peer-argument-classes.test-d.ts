// #413 (CORE-21, EXPR-26): the arguments of PostgreSQL's peer-typed functions (`greatest`, `least`, `coalesce`,
// `nullif`) must share one comparison class, as PostgreSQL 16 says: "GREATEST types integer and text cannot be
// matched", "COALESCE types text and uuid cannot be matched", "operator does not exist: integer = text". SQLite hands
// back whichever argument was chosen, so there the classes may differ (#414).
import { sqlMigrations, type GetQueryError } from "../../src/core/sql-database.ts"
import type { DbtyperError } from "../../src/dbtyper-error.ts"
import { postgresSqlDriver } from "../../src/postgres/index.ts"
import { sqliteBigintDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

type Incompatible = DbtyperError<2500, "Incompatible types in comparison">

const pg = sqlMigrations({ driver: postgresSqlDriver({ sql: undefined as never }) })
	.apply(
		`create table t (a integer not null, b bigint, d text not null, u uuid not null, f date not null, bo boolean not null, j jsonb not null);`,
	)
	.database()

// CORE-21: unlike classes in each peer-typed function
expectType<GetQueryError<typeof pg, `select least(a, d) as x from t`>>(toBe<Incompatible>())
expectType<GetQueryError<typeof pg, `select greatest(a, a, d) as x from t`>>(toBe<Incompatible>())
expectType<GetQueryError<typeof pg, `select greatest(d, u) as x from t`>>(toBe<Incompatible>())
expectType<GetQueryError<typeof pg, `select greatest(f, a) as x from t`>>(toBe<Incompatible>())
expectType<GetQueryError<typeof pg, `select greatest(bo, a) as x from t`>>(toBe<Incompatible>())
expectType<GetQueryError<typeof pg, `select coalesce(a, d) as x from t`>>(toBe<Incompatible>())
expectType<GetQueryError<typeof pg, `select nullif(a, d) as x from t`>>(toBe<Incompatible>())
// a NULL literal first fits every class: the later arguments are still checked
expectType<GetQueryError<typeof pg, `select greatest(null, a, d) as x from t`>>(toBe<Incompatible>())
// EXPR-26, PGT-16: a string literal against a numeric argument stays an error; against a uuid it fits
expectType<GetQueryError<typeof pg, `select coalesce(a, '5') as x from t`>>(toBe<Incompatible>())
const _uuid = await pg.query(`select greatest(u, '00000000-0000-0000-0000-000000000000') as x from t`)
expectType<typeof _uuid>(toBe<{ x: string }[]>())

// one class: no error; class "unknown" (jsonb) and the NULL literal fit
const _numbers = await pg.query(`select greatest(a, b, null) as x, coalesce(b, a) as y, nullif(a, 1.5) as z from t`)
expectType<typeof _numbers>(toBe<{ x: string; y: string; z: number | null }[]>())
expectType<GetQueryError<typeof pg, `select coalesce(j, j) as x from t`>>(toBe<null>())

// SQLite (#414): coalesce of unlike classes is the union, no error
const lite = sqlMigrations({ driver: sqliteBigintDriver })
	.apply(`create table s (i integer not null, n text not null);`)
	.database()
const _lite = await lite.query(`select coalesce(i, n) as x from s`)
expectType<typeof _lite>(toBe<{ x: bigint | string }[]>())
