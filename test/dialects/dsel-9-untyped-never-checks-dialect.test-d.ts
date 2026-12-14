// DSEL-9: queryUntyped and streamUntyped exist in both dialects and never check dialect syntax.
import { sqlMigrations } from "../../src/core/sql-database.ts"
import { mockDriver, sqliteMockDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe, type IsAny } from "../test-utils/type-test-utils.ts"

const lite = sqlMigrations({ driver: sqliteMockDriver }).database()
const pg = sqlMigrations({ driver: mockDriver }).database()

const _liteRows = await lite.queryUntyped(`select id::text from users`)
const _liteStream = await lite.streamUntyped(`select $$x$$`)
const _pgRows = await pg.queryUntyped(`insert or replace into users (id) values (1)`)
const _pgStream = await pg.streamUntyped("select `name` from users")

// The untyped methods return `any` rows (src/core/sql-database.ts), checked with IsAny (an `unknown` row fails).
expectType<typeof _liteRows extends Array<infer R> ? IsAny<R> : false>(toBe<true>())
expectType<typeof _liteStream extends AsyncIterable<infer R> ? IsAny<R> : false>(toBe<true>())
expectType<typeof _pgRows extends Array<infer R> ? IsAny<R> : false>(toBe<true>())
expectType<typeof _pgStream extends AsyncIterable<infer R> ? IsAny<R> : false>(toBe<true>())
