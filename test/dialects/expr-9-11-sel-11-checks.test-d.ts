// Check lines EXPR-9, EXPR-11 (verification/expressions.md) and SEL-11 (verification/select.md), spec 89e5e7c.
import { sqlMigrations, type GetQueryError } from "../../src/core/sql-database.ts"
import type { DbtyperError } from "../../src/dbtyper-error.ts"
import { mockDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

type Code<E> = E extends DbtyperError<infer C, string> ? C : E

const _db = sqlMigrations({ driver: mockDriver })
	.apply(`create table users (id int not null, name text not null, active boolean not null);`)
	.apply(`create table orders (id int not null, user_id int not null);`)
	.database()

// EXPR-9
expectType<Code<GetQueryError<typeof _db, `select (5 and true) as x from users`>>>(toBe<2604>())
expectType<Code<GetQueryError<typeof _db, `select * from users where true or 42`>>>(toBe<2605>())
expectType<Code<GetQueryError<typeof _db, `select not 42 as x;`>>>(toBe<2602>())

// EXPR-11
expectType<GetQueryError<typeof _db, `select * from users where case when active then 'yes' else 'no' end`>>(
	toBe<DbtyperError<2600, "Expression must be boolean, but has a type text.">>(),
)

// SEL-11
expectType<Code<GetQueryError<typeof _db, `select ghost from users;`>>>(toBe<2300>())
expectType<Code<GetQueryError<typeof _db, `select id from users join orders on users.id = orders.user_id;`>>>(
	toBe<3404>(),
)
