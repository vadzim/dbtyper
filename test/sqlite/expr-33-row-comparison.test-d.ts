// EXPR-33 on SQLite (#268): row comparison `(a, b) op (c, d)` is boolean, nullable if any element is; different lengths 2608; a row outside the row forms 2607
import { sqlMigrations, type GetQueryError } from "../../src/core/sql-database.ts"
import type { DbtyperError } from "../../src/dbtyper-error.ts"
import { sqliteMockDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

type Code<E> = E extends DbtyperError<infer C, string> ? C : E

const db = sqlMigrations({ driver: sqliteMockDriver })
	.apply(`create table t (id integer primary key, a integer not null, b integer, name text not null);`)
	.database()

// EXPR-33: a comparison is 0/1 (number) on SQLite, nullable when an element is
const _rows = await db.query(
	`select id, (a, b) = (b, a) as e, (a, id) < (1, 2) as l, (a, id) <> (id, a) as n from t where (a, b) != (b, a)`,
)
expectType<typeof _rows>(toBe<{ id: number; e: number | null; l: number; n: number }[]>())
const _lits = await db.query(`select (id, name) = (1, 'a') as eq, (id, b) <= (5, 6) as le from t`)
expectType<typeof _lits>(toBe<{ eq: number; le: number | null }[]>())
await db.query(`select id from t where (a, b, id) >= (?, ?, ?)`, [1, 2, 3])

// EXPR-33: rows of different lengths are 2608, a row anywhere else 2607
expectType<Code<GetQueryError<typeof db, `select id from t where (a, b) = (1, 2, 3)`>>>(toBe<2608>())
expectType<Code<GetQueryError<typeof db, `select (a, b) as r from t`>>>(toBe<2607>())
// a row IN a list of rows is typed since #281 (test/dialects/expr-33-row-values-281.test-d.ts)
