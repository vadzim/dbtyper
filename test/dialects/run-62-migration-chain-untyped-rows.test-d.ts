// RUN-62: the migration chain's database (after apply/applyUntyped steps) offers queryUntyped/streamUntyped with
// the same row type as the typed database: `Record<string, unknown>`, never `unknown` or `any`.
import { sqlMigrations } from "../../src/core/sql-database.ts"
import { mockDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

const chained = sqlMigrations({ driver: mockDriver }).applyUntyped("create table t (id integer)").database()

const rows = await chained.queryUntyped("select * from t")
expectType<typeof rows>(toBe<Array<Record<string, unknown>>>())

// @ts-expect-error RUN-62: 'rows[0].id' is of type 'unknown'
rows[0].id.toFixed()

for await (const _r of await chained.streamUntyped("select 1 as a")) {
	expectType<typeof _r>(toBe<Record<string, unknown>>())
}
