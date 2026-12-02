// #258: a type created with a quoted mixed-case name (`CREATE TYPE "Role" …`, every Prisma enum) keeps its case
// (STMT-2: a double-quoted identifier keeps its exact spelling), so a column of it is the union of its labels (PGT-13).
import { sqlMigrations, type GetQueryError } from "../../src/core/sql-database.ts"
import type { DbtyperError } from "../../src/dbtyper-error.ts"
import { mockDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

type Code<E> = E extends DbtyperError<infer C, string> ? C : E

const _db = sqlMigrations({ driver: mockDriver })
	.apply(
		`CREATE TYPE "Role" AS ENUM ('USER', 'ADMIN'); create type low as enum ('a', 'b');
CREATE TABLE "users" ("id" SERIAL NOT NULL, "role" "Role" NOT NULL DEFAULT 'USER', l low, rs "Role"[], q public."Role");`,
	)
	.database()

// Check PGT-13 (STMT-2)
const _r1 = await _db.query(`select role from users`)
expectType<typeof _r1>(toBe<{ role: "USER" | "ADMIN" }[]>())
const _r2 = await _db.query(`select * from users`)
expectType<typeof _r2>(
	toBe<
		{
			id: number
			role: "USER" | "ADMIN"
			l: "a" | "b" | null
			rs: readonly ("USER" | "ADMIN")[] | null
			q: "USER" | "ADMIN" | null
		}[]
	>(),
)
const _r3 = await _db.query(`select 'ADMIN'::"Role" as a, cast('USER' as public."Role") as b, '{}'::"Role"[] as c`)
expectType<typeof _r3>(toBe<{ a: "USER" | "ADMIN"; b: "USER" | "ADMIN"; c: readonly ("USER" | "ADMIN")[] }[]>())

// PGT-14: the labels of "Role" are checked, in comparisons, casts and inserts
expectType<Code<GetQueryError<typeof _db, `select id from users where role = 'GUEST'`>>>(toBe<2511>())
expectType<Code<GetQueryError<typeof _db, `select 'GUEST'::"Role" as a`>>>(toBe<2511>())
expectType<Code<GetQueryError<typeof _db, `insert into users (role) values ('GUEST')`>>>(toBe<2511>())

// STMT-2: "Role" and role are two types; ALTER TYPE / DROP TYPE / CREATE DOMAIN name the quoted one as written
const _two = sqlMigrations({ driver: mockDriver })
	.apply(`create type "Role" as enum ('USER'); create type role as enum ('x', 'y')`)
	.apply(`alter type "Role" add value 'ADMIN'; alter type "Role" rename value 'USER' to 'MEMBER'`)
	.apply(`create domain "Email" as text not null; create table t (a "Role", b role, e "Email", ab "Role"[] not null)`)
	.database()
const _t1 = await _two.query(`select a, b, e, ab from t`)
expectType<typeof _t1>(
	toBe<{ a: "MEMBER" | "ADMIN" | null; b: "x" | "y" | null; e: string; ab: readonly ("MEMBER" | "ADMIN")[] }[]>(),
)
const _t2 = await _two.query(`select a::text as s, 'x'::role as r, 'ADMIN'::"Role" as q from t`)
expectType<typeof _t2>(toBe<{ s: string | null; r: "x" | "y"; q: "MEMBER" | "ADMIN" }[]>())
// an unquoted Role folds to role
expectType<GetQueryError<typeof _two, `select 'ADMIN'::Role as q`>>(
	toBe<DbtyperError<2511, "'ADMIN' is not a value of enum role">>(),
)
expectType<GetQueryError<typeof _two, `select 'x'::"Role" as q`>>(
	toBe<DbtyperError<2511, "'x' is not a value of enum Role">>(),
)

// DROP TYPE role leaves "Role"; a function signature naming "Role" is accepted (CREATE FUNCTION is skipped)
const _drop = sqlMigrations({ driver: mockDriver })
	.apply(`create type "Role" as enum ('USER'); create type role as enum ('x'); drop type role;`)
	.apply(`create function f(r "Role") returns "Role" as $$ select r $$ language sql;`)
	.apply(`create table d (r "Role" not null)`)
	.database()
const _d1 = await _drop.query(`select r, 'USER'::"Role" as c from d`)
expectType<typeof _d1>(toBe<{ r: "USER"; c: "USER" }[]>())
expectType<Code<GetQueryError<typeof _drop, `select 'x'::role as c`>>>(toBe<3506>())

// STMT-2: a quoted name that is a built-in in another case is another type: "Date" is a composite type here, not
// date, and "TEXT" does not exist; neither has a TypeScript mapping (CORE-14, 3506)
const _builtin = sqlMigrations({ driver: mockDriver })
	.apply(`create type "Date" as (x int); create table b (a "Date", h "TEXT", d date)`)
	.database()
const _b1 = await _builtin.query(`select d from b`)
expectType<typeof _b1>(toBe<{ d: Date | null }[]>())
expectType<Code<GetQueryError<typeof _builtin, `select a from b`>>>(toBe<3506>())
expectType<Code<GetQueryError<typeof _builtin, `select h from b`>>>(toBe<3506>())
