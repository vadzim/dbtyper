// #252 (PostgreSQL): `ALTER TYPE … RENAME TO` (PGT-48; SPEC-Q TYPE-RENAME-TO) and row-value comparison
// `(a, b) op (c, d)` (EXPR-33; SPEC-Q EXPR-ROW-COMPARE); both as PostgreSQL documents them.
import { sqlMigrations, type GetApplyError, type GetQueryError } from "../../src/core/sql-database.ts"
import type { DbtyperError } from "../../src/dbtyper-error.ts"
import { mockDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"
import type { ErrorCode } from "../test-utils/error-test-utils.ts"

type Code<E> = E extends DbtyperError<infer C, string> ? C : E

// the issue's repro: the type is renamed, the columns that use it keep it (arrays, views, domains too)
const db = sqlMigrations({ driver: mockDriver })
	.apply(
		`create type mood as enum ('x', 'y');
		 create table t (id int primary key, a int not null, b int, m mood not null, ms mood[]);
		 create view v as select id, m from t;
		 create domain dmood as mood;
		 create table d (id int primary key, dm dmood);
		 alter type mood rename to mood2;
		 alter type public."mood2" rename to "Mood";
		 create type mood as enum ('fresh');
		 create table n (id int primary key, m mood not null);`,
	)
	.database()

const _cols = await db.query(`select m, ms from t`)
expectType<typeof _cols>(toBe<{ m: "x" | "y"; ms: readonly ("x" | "y")[] | null }[]>())
const _view = await db.query(`select m from v`)
expectType<typeof _view>(toBe<{ m: "x" | "y" }[]>())
const _dom = await db.query(`select dm from d`)
expectType<typeof _dom>(toBe<{ dm: "x" | "y" | null }[]>())
// the new name in casts, the old one is free again
const _cast = await db.query(`select 'x'::"Mood" as a, m from n`)
expectType<typeof _cast>(toBe<{ a: "x" | "y"; m: "fresh" }[]>())
expectType<Code<GetQueryError<typeof db, `select 'x'::mood2 as a`>>>(toBe<3506>())
// ADD VALUE on the renamed type changes the columns
const db2 = sqlMigrations({ driver: mockDriver })
	.apply(
		`create type mood as enum ('x'); create table t (id int primary key, m mood);
		 alter type mood rename to mood2; alter type mood2 add value 'z';`,
	)
	.database()
const _added = await db2.query(`select m from t`)
expectType<typeof _added>(toBe<{ m: "x" | "z" | null }[]>())

// errors: the new name is taken, no name after TO, neither VALUE nor TO after RENAME (was 1814 "after ADD")
const _base = sqlMigrations({ driver: mockDriver }).apply(
	`create type mood as enum ('x'); create type other as enum ('o');`,
)
type ApplyCode<S extends string> = ErrorCode<GetApplyError<typeof _base, S>>
expectType<ApplyCode<`alter type mood rename to other;`>>(toBe<3215>())
expectType<ApplyCode<`alter type mood rename to;`>>(toBe<4105>())
expectType<ApplyCode<`alter type mood rename x to y;`>>(toBe<1818>())
expectType<ApplyCode<`alter type mood add x;`>>(toBe<1814>())

// row-value comparison: boolean, nullable when an element is
const _rows = await db.query(
	`select id, (a, b) = (b, a) as e, (a, id) < (1, 2) as l, (a, id) <> (id, a) as n from t where (a, b) != (b, a)`,
)
expectType<typeof _rows>(toBe<{ id: number; e: boolean | null; l: boolean; n: boolean }[]>())
await db.query(`select id from t where (a, b, id) >= ($1, $2, $3)`, [1, 2, 3])

// a row outside a comparison, and rows of different lengths
expectType<Code<GetQueryError<typeof db, `select (a, b) as r from t`>>>(toBe<2607>())
expectType<Code<GetQueryError<typeof db, `select id from t where (a, b) = (1, 2, 3)`>>>(toBe<2608>())
