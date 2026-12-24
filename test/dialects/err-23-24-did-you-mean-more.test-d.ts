// ERR-23 and ERR-24 beyond their Check lines (#363, by the implementer): the other clause keywords, the cases that stay
// 1105 or 1009, the column suggestion in an INSERT column list and UPDATE SET, and the bounds of the search (20
// characters, 50 candidate names).
import { sqlMigrations, type CheckedSql } from "../../src/index.ts"
import { mockDriver, sqliteDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

const schema = `create table users (id integer not null, name text, a_column_name_of_21_ch text);
create table wide (c01xx integer, c02xx integer, c03xx integer, c04xx integer, c05xx integer, c06xx integer, c07xx integer, c08xx integer, c09xx integer, c10xx integer, c11xx integer, c12xx integer, c13xx integer, c14xx integer, c15xx integer, c16xx integer, c17xx integer, c18xx integer, c19xx integer, c20xx integer, c21xx integer, c22xx integer, c23xx integer, c24xx integer, c25xx integer, c26xx integer, c27xx integer, c28xx integer, c29xx integer, c30xx integer, c31xx integer, c32xx integer, c33xx integer, c34xx integer, c35xx integer, c36xx integer, c37xx integer, c38xx integer, c39xx integer, c40xx integer, c41xx integer, c42xx integer, c43xx integer, c44xx integer, c45xx integer, c46xx integer, c47xx integer, c48xx integer, c49xx integer, c50xx integer, c51xx integer, c52xx integer, c53xx integer, c54xx integer, c55xx integer, c56xx integer, c57xx integer, c58xx integer, c59xx integer, c60xx integer);`
export const lite = sqlMigrations({ driver: sqliteDriver }).apply(schema).database()
export const pg = sqlMigrations({ driver: mockDriver }).apply(schema).database()

type Has<T, S extends string> = T extends `${string}${S}${string}` ? true : false

// ERR-23: an implicit alias one edit away from a clause keyword is the unexpected word
expectType<CheckedSql<typeof pg, `select id from users ordr by id`>>(
	toBe<"error [dbtyper:1007]: Unexpected token at: ordr; did you mean ORDER? (line 1, col 22): select id from users ▶ordr◀ by id">(),
)
expectType<Has<CheckedSql<typeof lite, `select id from users limt 5`>, "did you mean LIMIT? (line 1, col 22)">>(
	toBe<true>(),
)
// ERR-23: else the word the parse stopped at
expectType<Has<CheckedSql<typeof lite, `select id from users where id = 1 grup by id`>, "did you mean GROUP?">>(
	toBe<true>(),
)
expectType<Has<CheckedSql<typeof pg, `select id from users u wher id = 1`>, "▶wher◀">>(toBe<true>())
expectType<Has<CheckedSql<typeof pg, `select id from users limit 1 offst 2`>, "did you mean OFFSET?">>(toBe<true>())
// STMT-9: a trailing word near no keyword keeps 1105, at the word (#392: as DML-6 and the Check of ERR-11 have it)
expectType<CheckedSql<typeof pg, `select id from users u zzzz`>>(
	toBe<"error [dbtyper:1105]: Expected semicolon after SELECT (line 1, col 24): select id from users u ▶zzzz◀">(),
)
// STMT-9: not a word, still 1105; a stray closing bracket is still 1009
expectType<Has<CheckedSql<typeof pg, `select id from users u 2`>, "dbtyper:1105">>(toBe<true>())
expectType<Has<CheckedSql<typeof pg, `select id from users)`>, "dbtyper:1009">>(toBe<true>())

// ERR-24: the target table's columns in an INSERT column list and UPDATE SET
expectType<
	Has<
		CheckedSql<typeof pg, `insert into users (id, nmae) values (1, 'a')`>,
		"dbtyper:2302]: Unknown column nmae in INSERT column list; did you mean name?"
	>
>(toBe<true>())
expectType<
	Has<
		CheckedSql<typeof lite, `update users set nmae = 'a'`>,
		"dbtyper:2302]: Unknown column nmae in UPDATE SET; did you mean name?"
	>
>(toBe<true>())
// ERR-24: in a join, the column of the other table
expectType<
	Has<
		CheckedSql<typeof pg, `select u.id from users u join wide w on w.c01xx = u.id where nmae = 'x'`>,
		"did you mean name?"
	>
>(toBe<true>())
// ERR-24: names of more than 20 characters are not compared
expectType<Has<CheckedSql<typeof pg, `select a_column_name_of_21_cx from users`>, "dbtyper:2300">>(toBe<true>())
// ERR-24: only the first 50 candidate names are looked at (c55xx is the 55th column of `wide`)
expectType<Has<CheckedSql<typeof pg, `select c03xy from wide`>, "did you mean c03xx?">>(toBe<true>())
expectType<Has<CheckedSql<typeof pg, `select c55xy from wide`>, "dbtyper:2300">>(toBe<true>())
// SEL-9: an unknown table of an INSERT is suggested too
expectType<Has<CheckedSql<typeof pg, `insert into userz (id) values (1)`>, "dbtyper:2222]: Unknown table userz in">>(
	toBe<true>(),
)

// ERR-23: the end of INSERT, UPDATE and DELETE: a misspelled clause keyword at the stop is named
expectType<
	Has<
		CheckedSql<typeof pg, `insert into users (id) values (1) retrning id`>,
		"dbtyper:1007]: Unexpected token at: retrning; did you mean RETURNING? (line 1, col 35)"
	>
>(toBe<true>())
expectType<Has<CheckedSql<typeof lite, `delete from users where id = 1 retrning id`>, "did you mean RETURNING?">>(
	toBe<true>(),
)
expectType<
	Has<CheckedSql<typeof pg, `update users set name = 'a' where id = 1 retrning id`>, "did you mean RETURNING?">
>(toBe<true>())
// STMT-9: there a word near no keyword keeps 1105
expectType<Has<CheckedSql<typeof pg, `delete from users where id = 1 zzzz`>, "dbtyper:1105">>(toBe<true>())
// ERR-24: ON CONFLICT columns
expectType<
	Has<
		CheckedSql<typeof pg, `insert into users (id) values (1) on conflict (nmae) do nothing`>,
		"dbtyper:2302]: Unknown column nmae in ON CONFLICT; did you mean name?"
	>
>(toBe<true>())
