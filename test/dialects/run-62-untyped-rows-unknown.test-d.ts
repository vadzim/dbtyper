// RUN-62: queryUntyped rows are `Record<string, unknown>[]` and streamUntyped yields `Record<string, unknown>`, not `any`.
import { sqlMigrations } from "../../src/core/sql-database.ts"
import { mockDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

const db = sqlMigrations({ driver: mockDriver }).database()

const rows = await db.queryUntyped("select * from users tablesample system (10);")
expectType<typeof rows>(toBe<Record<string, unknown>[]>())

// a member is `unknown`: using it as a number is a compile error, a cast compiles
// @ts-expect-error RUN-62: 'rows[0].id' is of type 'unknown'
rows[0].id.toFixed()
;(rows[0]?.id as number).toFixed()

for await (const _r of await db.streamUntyped("select 1 as a")) {
	expectType<typeof _r>(toBe<Record<string, unknown>>())
}
