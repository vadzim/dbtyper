// PGT-52 (spec PR #42, #301): `grouping(e, …)` stands in the select list, HAVING or ORDER BY of a grouped SELECT with
// every argument a GROUP BY key; anywhere else (no GROUP BY, WHERE, a non-key argument) it is 3419.
import { sqlMigrations, type GetQueryError } from "../../src/core/sql-database.ts"
import { mockDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

type Code<E> = E extends { __sql_parser_error_code__: infer C } ? C : E

const db = sqlMigrations({ driver: mockDriver })
	.apply(
		`create table users (id integer primary key, name text not null, age integer not null);
create table posts (id integer primary key, user_id integer not null);`,
	)
	.database()
type Err<S extends string> = Code<GetQueryError<typeof db, S>>

// no GROUP BY
expectType<Err<`select grouping(id) from users`>>(toBe<3419>())
expectType<Err<`select count(*), grouping(id) from users`>>(toBe<3419>())
expectType<Err<`select 1 + GROUPING(id) as g from users`>>(toBe<3419>())
// WHERE
expectType<Err<`select id from users where grouping(id) = 0`>>(toBe<3419>())
expectType<Err<`select id from users where id > 1 and grouping(id) = 0 group by id`>>(toBe<3419>())
// HAVING
const _having = await db.query(`select name, count(*) as c from users group by name having grouping(name) = 0`)
expectType<typeof _having>(toBe<{ name: string; c: string }[]>())
expectType<Err<`select name from users group by name having grouping(id) = 0`>>(toBe<3419>())
expectType<Err<`select count(*) from users having grouping(id) = 0`>>(toBe<3419>())
// ORDER BY
const _order = await db.query(`select name from users group by name order by grouping(name), name`)
expectType<typeof _order>(toBe<{ name: string }[]>())
expectType<Err<`select name from users group by name order by grouping(id)`>>(toBe<3419>())
expectType<Err<`select name from users order by grouping(name)`>>(toBe<3419>())
// still fine: the select list of a grouped SELECT, a subquery's own GROUP BY
const _list = await db.query(`select name, grouping(name) as g from users group by name`)
expectType<typeof _list>(toBe<{ name: string; g: number }[]>())
const _sub = await db.query(
	`select name, (select count(*) from posts where user_id = 1) as c from users group by name having grouping(name) = 0`,
)
expectType<typeof _sub>(toBe<{ name: string; c: string }[]>())
