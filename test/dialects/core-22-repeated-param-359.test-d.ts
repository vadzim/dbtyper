// #359 Check CORE-22 (verification/core-typing.md): a repeated parameter takes the type of its first position; a later
// position of another comparison class is dbtyper:2500, in both dialects.
import { sqlMigrations, type GetQueryError } from "../../src/core/sql-database.ts"
import type { DbtyperError } from "../../src/dbtyper-error.ts"
import { postgresSqlDriver } from "../../src/postgres/index.ts"
import type { QueryParamTypes } from "../test-utils/query-param-types.ts"
import { sqliteDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

const pg = sqlMigrations({ driver: postgresSqlDriver({ sql: undefined as never }) })
	.apply(`create table t (a integer not null, b bigint not null, n text not null);`)
	.database()
const _lite = sqlMigrations({ driver: sqliteDriver })
	.apply(`create table users (id integer not null, name text not null);`)
	.database()

// Check CORE-22 PostgreSQL: integer and bigint are one class, the parameter is typed by its first position
const _pgOk = await pg.query("select n from t where a = :x or b = :x", { x: 1 })
expectType<typeof _pgOk>(toBe<{ n: string }[]>())
expectType<QueryParamTypes<typeof pg, "select n from t where a = :x or b = :x", { x: 1 }>>(toBe<{ x: number }>())
const _pgPositional = await pg.query("select n from t where a = $1 or b = $1", [1])
expectType<typeof _pgPositional>(toBe<{ n: string }[]>())
expectType<QueryParamTypes<typeof pg, "select n from t where a = $1 or b = $1", [1]>>(toBe<[number]>())

// Check CORE-22 PostgreSQL: a later position of another class is 2500
expectType<GetQueryError<typeof pg, "select n from t where a = :x and n = :x", { x: 1 }>>(
	toBe<DbtyperError<2500, "Incompatible types in comparison">>(),
)
expectType<GetQueryError<typeof pg, "select n from t where a = $1 and n = $1", [1]>>(
	toBe<DbtyperError<2500, "Incompatible types in comparison">>(),
)

// Check CORE-22 SQLite: :name and ?NNN
expectType<GetQueryError<typeof _lite, "select name from users where id = :x and name = :x", { x: 1 }>>(
	toBe<DbtyperError<2500, "Incompatible types in comparison">>(),
)
expectType<GetQueryError<typeof _lite, "select name from users where id = ?1 and name = ?1", [1]>>(
	toBe<DbtyperError<2500, "Incompatible types in comparison">>(),
)
