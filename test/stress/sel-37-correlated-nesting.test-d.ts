// SEL-37: correlated select-list subqueries nest 6 levels; the 7th hits the TypeScript instantiation limit (TS2589).
// Measured 2026-12-02, TS 7.0.2 (the design's spike measured 9 with another design; SPEC-Q SEL-37 in DECISIONS.md).
import { sqlMigrations } from "../../src/core/sql-database.ts"
import { mockDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

const pg = sqlMigrations({ driver: mockDriver })
	.apply(`create table users (id integer not null, name text not null);`)
	.database()

const six = await pg.query(
	`select (select (select (select (select (select (select u6.id from users u6 where u6.id = u5.id) from users u5 where u5.id = u4.id) from users u4 where u4.id = u3.id) from users u3 where u3.id = u2.id) from users u2 where u2.id = u1.id) from users u1 where u1.id = u0.id) as x from users u0`,
)
expectType<typeof six>(toBe<{ x: number | null }[]>())

// @ts-expect-error TS2589
await pg.query(`select (select (select (select (select (select (select (select u7.id from users u7 where u7.id = u6.id) from users u6 where u6.id = u5.id) from users u5 where u5.id = u4.id) from users u4 where u4.id = u3.id) from users u3 where u3.id = u2.id) from users u2 where u2.id = u1.id) from users u1 where u1.id = u0.id) as x from users u0`)
