// RUN-51: SQL that is a plain `string` is a compile error naming queryUntyped; queryUntyped takes it (RUN-13).
import { sqlMigrations } from "../../src/core/sql-database.ts"
import { postgresSqlDriver } from "../../src/postgres/index.ts"
import { betterSqlite3Driver } from "../../src/sqlite/index.ts"
import type { RequireLiteralSql } from "../../src/core/sql-query-types.ts"
import { expectType, toBe, type IsAny } from "../test-utils/type-test-utils.ts"

const pg = sqlMigrations({ driver: postgresSqlDriver({ sql: undefined as never }) })
	.apply(`create table t (id integer not null);`)
	.database()
const lite = sqlMigrations({ driver: betterSqlite3Driver(undefined as never) })
	.apply(`create table t (id integer not null);`)
	.database()

// RUN-51: the error text, code 2120
expectType<RequireLiteralSql<string>>(
	toBe<"error [dbtyper:2120]: SQL must be a string literal to be type-checked; for SQL built at run time use queryUntyped or streamUntyped">(),
)
expectType<RequireLiteralSql<"select 1">>(toBe<"select 1">())

const s: string = "select 1"

// @ts-expect-error RUN-51
await pg.query(s)
// @ts-expect-error RUN-51
await pg.query("select 1" as string)
// @ts-expect-error RUN-51
await pg.query(s, [1])
// @ts-expect-error RUN-51
await pg.stream(s)
// @ts-expect-error RUN-51
await lite.query(s)
// @ts-expect-error RUN-51
await lite.query("select 1" as string)
// @ts-expect-error RUN-51
sqlMigrations({ driver: postgresSqlDriver({ sql: undefined as never }) }).apply(s)

const _rows = await pg.queryUntyped(s)
expectType<typeof _rows extends Array<infer R> ? IsAny<R> : false>(toBe<true>())
const _rows2 = await lite.queryUntyped(s)
expectType<typeof _rows2 extends Array<infer R> ? IsAny<R> : false>(toBe<true>())
