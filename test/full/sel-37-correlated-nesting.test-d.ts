// Check SEL-37 (spec f887969): four nested correlated select-list subqueries, each reading the level above, type; five give `dbtyper:5502`.
import { sqlMigrations, type GetQueryError } from "../../src/core/sql-database.ts"
import { mockDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"
import type { ErrorCode } from "../test-utils/error-test-utils.ts"

const pg = sqlMigrations({ driver: mockDriver })
	.apply(`create table users (id integer not null, name text not null);`)
	.database()

// SEL-37, LIM-4: 4 nested scalar subqueries in the select list type
const _four = await pg.query(
	`select (select (select (select (select u5.id from users u5 where u5.id = u4.id) from users u4 where u4.id = u3.id) from users u3 where u3.id = u2.id) from users u2 where u2.id = u1.id) as x from users u1`,
)
expectType<typeof _four>(toBe<{ x: number | null }[]>())

// SEL-37, LIM-9: a 5th nested scalar subquery is dbtyper:5502
type Five = GetQueryError<
	typeof pg,
	`select (select (select (select (select (select u6.id from users u6 where u6.id = u5.id) from users u5 where u5.id = u4.id) from users u4 where u4.id = u3.id) from users u3 where u3.id = u2.id) from users u2 where u2.id = u1.id) as x from users u1`
>
expectType<ErrorCode<Five>>(toBe<5502>())
