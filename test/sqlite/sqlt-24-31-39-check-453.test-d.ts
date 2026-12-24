// SQLT-24, SQLT-31, SQLT-39 Checks (#453), SQLite, `users (id integer primary key, name text not null, email text, score real, avatar blob)`.
import { sqlMigrations, type GetApplyError, type GetQueryError } from "../../src/core/sql-database.ts"
import { sqliteDriver } from "../test-utils/test-databases.ts"
import { type ErrorCode, type ErrorMessage } from "../test-utils/error-test-utils.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

const base = sqlMigrations({ driver: sqliteDriver })
const usersDdl = `create table users (id integer primary key, name text not null, email text, score real, avatar blob);`

// SQLT-24: in a SQLite chain `create virtual table f using fts5 (body)` is applied; `create virtual table r using rtree (id, x0, x1)`,
// `attach database 'x.db' as x` and `detach database x` are compile errors.
type Fts = GetApplyError<typeof base, `create virtual table f using fts5 (body)`>
expectType<ErrorCode<Fts>>(toBe<null>())
type Rtree = GetApplyError<typeof base, `create virtual table r using rtree (id, x0, x1)`>
expectType<ErrorCode<Rtree>>(toBe<1916>())
expectType<ErrorMessage<Rtree>>(toBe<"CREATE VIRTUAL TABLE is not supported in migrations">())
type Attach = GetApplyError<typeof base, `attach database 'x.db' as x`>
expectType<ErrorCode<Attach>>(toBe<1916>())
expectType<ErrorMessage<Attach>>(toBe<"ATTACH is not supported in migrations">())
type Detach = GetApplyError<typeof base, `detach database x`>
expectType<ErrorCode<Detach>>(toBe<1916>())
expectType<ErrorMessage<Detach>>(toBe<"DETACH is not supported in migrations">())

const _db = base.apply(usersDdl).database()

// SQLT-31: `select * from users where id = ? and name = :n` is a compile error
type Mixed = GetQueryError<typeof _db, `select * from users where id = ? and name = :n`>
expectType<ErrorCode<Mixed>>(toBe<1007>())
// SQLT-31: `select * from users where id = :a or id = @a or id = $a` takes one parameter `a: number`
expectType<
	ErrorCode<GetQueryError<typeof _db, `select * from users where id = :a or id = @a or id = $a`, { a: number }>>
>(toBe<null>())
expectType<
	ErrorCode<GetQueryError<typeof _db, `select * from users where id = :a or id = @a or id = $a`, { a: string }>>
>(toBe<2509>())
// SQLT-31: `where id = :a and name = @a` is a compile error (the key `a` gets two types)
type TwoTypes = GetQueryError<typeof _db, `select * from users where id = :a and name = @a`, { a: number }>
expectType<ErrorCode<TwoTypes>>(toBe<2500>())
expectType<ErrorMessage<TwoTypes>>(toBe<"Incompatible types in comparison">())

// SQLT-39: the Check's `insert into users default values` needs a `name` that has a default; with `name text not null`
// and no default it is an error (the CHECK's fixture does not allow it), so this table gives `name` a default.
const db39 = base
	.apply(`create table users (id integer primary key, name text not null default '', email text);`)
	.database()
// SQLT-39: `insert or replace into users (id, name) values (1, 'a'), (2, 'b')`
expectType<ErrorCode<GetQueryError<typeof db39, `insert or replace into users (id, name) values (1, 'a'), (2, 'b')`>>>(
	toBe<null>(),
)
const _a = await db39.query(`insert or replace into users (id, name) values (1, 'a'), (2, 'b') returning id`)
expectType<typeof _a>(toBe<Array<{ id: number }>>())
// SQLT-39: `replace into users (id, name) values (3, 'c')`
expectType<ErrorCode<GetQueryError<typeof db39, `replace into users (id, name) values (3, 'c')`>>>(toBe<null>())
const _b = await db39.query(`replace into users (id, name) values (3, 'c') returning id`)
expectType<typeof _b>(toBe<Array<{ id: number }>>())
// SQLT-39: `update or ignore users set name = 'x' where id = 1`
expectType<ErrorCode<GetQueryError<typeof db39, `update or ignore users set name = 'x' where id = 1`>>>(toBe<null>())
const _c = await db39.query(`update or ignore users set name = 'x' where id = 1 returning id`)
expectType<typeof _c>(toBe<Array<{ id: number }>>())
// SQLT-39: `insert into users default values`
expectType<ErrorCode<GetQueryError<typeof db39, `insert into users default values`>>>(toBe<null>())
const _d = await db39.query(`insert into users default values returning id`)
expectType<typeof _d>(toBe<Array<{ id: number }>>())
// SQLT-39: `insert into users (id, name) select id, name from users`
expectType<ErrorCode<GetQueryError<typeof db39, `insert into users (id, name) select id, name from users`>>>(
	toBe<null>(),
)
const _e = await db39.query(`insert into users (id, name) select id, name from users returning id`)
expectType<typeof _e>(toBe<Array<{ id: number }>>())
