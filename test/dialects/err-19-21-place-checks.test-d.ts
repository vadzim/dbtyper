// Check lines of ERR-19 and ERR-21 (#362, spec errors.md "Where the error is"): end-of-text and whole-statement places,
// errors without a place, and the long-text guard. Written test-first by the #362 parent agent, not by the implementer
// (METHOD §6.5): never weaken these; a wrong one is a SPEC-Q. ERR-21's instantiation half is measured, not tested here.
import { sqlMigrations, type CheckedSql } from "../../src/index.ts"
import type { DataBase } from "../../src/core/sql-database.ts"
import type { CheckSqlValidForStream, QueryParams } from "../../src/core/sql-query-types.ts"
import type { ParamsDriverConfig } from "../../src/core/sql-driver.ts"
import { mockDriver, sqliteDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

const schema = `create table users (id text not null, name text);`
export const lite = sqlMigrations({ driver: sqliteDriver }).apply(schema).database()
export const pg = sqlMigrations({ driver: mockDriver }).apply(schema).database()

/** The error text `stream(S)` reports on database `D` (the same check `stream` runs), or `S` when it is valid. */
type StreamText<D, S extends string> =
	D extends DataBase<infer Db, infer Config>
		? CheckSqlValidForStream<ParamsDriverConfig<Config, null>, Db, S, QueryParams<Config, Db, S, null>>
		: never

type HasPlace<S> = S extends `${string}(line ${string}` ? true : false

// Check ERR-19: an error about the end of the text: an empty marker just after the last token
expectType<
	CheckedSql<typeof lite, `select id from users where`> extends `error [dbtyper:${number}]: ${string}where ▶◀`
		? true
		: false
>(toBe<true>())
expectType<
	CheckedSql<typeof pg, `select id from users where`> extends `error [dbtyper:${number}]: ${string}where ▶◀`
		? true
		: false
>(toBe<true>())
// Check ERR-19: an error about a whole statement (3501) marks the statement's first word
type Stream3501<S> = S extends `error [dbtyper:3501]: ${string} (line 1, col 1): ▶insert◀ into users${string}`
	? true
	: false
expectType<Stream3501<StreamText<typeof lite, "insert into users (id, name) values ('1', 'Alice')">>>(toBe<true>())
expectType<Stream3501<StreamText<typeof pg, "insert into users (id, name) values ('1', 'Alice')">>>(toBe<true>())
// Check ERR-19: a parameter value of the wrong type has no place
type WrongValue = CheckedSql<typeof lite, "select id from users where id = :id", { id: 1 }>
expectType<WrongValue extends `error [dbtyper:${number}]: ${string}` ? true : false>(toBe<true>())
expectType<HasPlace<WrongValue>>(toBe<false>())
// Check ERR-19: SQL that is not a literal (2120) has no place
type NotLiteral = CheckedSql<typeof pg, string>
expectType<NotLiteral extends `error [dbtyper:2120]: ${string}` ? true : false>(toBe<true>())
expectType<HasPlace<NotLiteral>>(toBe<false>())

// Check ERR-21: SQL of 20 000 characters with an error at its end: the excerpt is kept, the place is left out, no TS2589
type X10 = "xxxxxxxxxx"
type X100 = `${X10}${X10}${X10}${X10}${X10}${X10}${X10}${X10}${X10}${X10}`
type X1000 = `${X100}${X100}${X100}${X100}${X100}${X100}${X100}${X100}${X100}${X100}`
type X20000 =
	`${X1000}${X1000}${X1000}${X1000}${X1000}${X1000}${X1000}${X1000}${X1000}${X1000}${X1000}${X1000}${X1000}${X1000}${X1000}${X1000}${X1000}${X1000}${X1000}${X1000}`
type Long = CheckedSql<typeof lite, `select '${X20000}' as a from users where`>
expectType<Long extends `error [dbtyper:${number}]: ${string}: ${string}where ▶◀` ? true : false>(toBe<true>())
expectType<HasPlace<Long>>(toBe<false>())
