// #404 error wording: PARAM-Q2 (1007 says the parameters argument is missing), SEL-6 (3401 hint), ERR-19 / ERR-Q20 (3506 has no place; 2501 only where its operand is unknown), CORE-6 (2509 null hint only for null)
import { sqlMigrations, type CheckedSql, type GetQueryError } from "../../src/core/sql-database.ts"
import { postgresSqlDriver } from "../../src/postgres/index.ts"
import type { DbtyperError } from "../../src/dbtyper-error.ts"
import { sqliteDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

const schema = `create table users (id integer not null, name text not null); create table orders (id integer not null, user_id integer not null);`
export const pg = sqlMigrations({ driver: postgresSqlDriver({ sql: undefined as never }) })
	.apply(schema)
	.database()
export const lt = sqlMigrations({ driver: sqliteDriver }).apply(schema).database()

// PARAM-Q2: a named or positional parameter in a call with no parameters argument
expectType<CheckedSql<typeof pg, "select id from users where name = :n">>(
	toBe<"error [dbtyper:1007]: Unexpected token at: :; the parameters argument is missing (line 1, col 35): …from users where name = ▶:◀n">(),
)
expectType<CheckedSql<typeof pg, "select id from users where id = $1">>(
	toBe<"error [dbtyper:1007]: Unexpected token at: $1; the parameters argument is missing (line 1, col 33): …from users where id = ▶$1◀">(),
)
expectType<CheckedSql<typeof lt, "select id from users where id = ?">>(
	toBe<"error [dbtyper:1007]: Unexpected token at: ?; the parameters argument is missing (line 1, col 33): …from users where id = ▶?◀">(),
)
// a call with values of the wrong style keeps the plain message
expectType<GetQueryError<typeof pg, "select id from users where id = :n", [1]>>(
	toBe<DbtyperError<1007, "Unexpected token at: :">>(),
)

// SEL-6: the hint only where a join gives the star several items
expectType<GetQueryError<typeof pg, "select * from users join orders on users.id = orders.user_id">>(
	toBe<
		DbtyperError<
			3401,
			"SELECT * requires a single FROM table; name the columns of each FROM item instead, e.g. `u.*, o.col`"
		>
	>(),
)
expectType<GetQueryError<typeof pg, "select *">>(toBe<DbtyperError<3401, "SELECT * requires a single FROM table">>())

// ERR-19: 2501 is placed at its operand where the type check knows it (test/dialects/err-q10-expression-places.test-d.ts), and has no place where it does not (a literal operand), never the statement's first word
expectType<CheckedSql<typeof pg, "select 'a' + 1 as x">>(
	toBe<"error [dbtyper:2501]: Incompatible types in arithmetic">(),
)

// CORE-6: the null hint only when null was passed
expectType<GetQueryError<typeof pg, "select id from users where id = :n", { n: "a" }>>(
	toBe<DbtyperError<2509, "Incompatible value type for parameter :n">>(),
)
expectType<GetQueryError<typeof pg, "select id from users where id = :n", { n: null }>>(
	toBe<
		DbtyperError<
			2509,
			"Incompatible value type for parameter :n (null is not accepted here; pass a value of the SQL type, or write IS NULL in the SQL)"
		>
	>(),
)
