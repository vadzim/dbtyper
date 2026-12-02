// #244 (DML-21): INSERT … SELECT with a parenthesized SELECT, and a SELECT without FROM followed by RETURNING or
// ON CONFLICT, typed like their VALUES forms.
import { sqlMigrations, type GetQueryError } from "../../src/core/sql-database.ts"
import { mockDriver, sqliteMockDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

const db = sqlMigrations({ driver: mockDriver })
	.apply(`create table u (id int primary key, t_id int);`)
	.database()

// DML-21: a parenthesized SELECT
expectType<GetQueryError<typeof db, `insert into u (id, t_id) (select 1, 2)`>>(toBe<null>())
const _paren = await db.query(`insert into u (id, t_id) (select 1, 2) returning id`)
expectType<typeof _paren>(toBe<Array<{ id: number }>>())

// DML-21: RETURNING and ON CONFLICT after a SELECT without FROM
const _ret = await db.query(`insert into u (id, t_id) select 1, 2 returning id`)
expectType<typeof _ret>(toBe<Array<{ id: number }>>())
expectType<GetQueryError<typeof db, `insert into u (id, t_id) select 1, 2 on conflict do nothing`>>(toBe<null>())
const _bulk = await db.query(`insert into u (id) select unnest(:ids::int[]) returning id, t_id`, { ids: [1, 2] })
expectType<typeof _bulk>(toBe<Array<{ id: number; t_id: number | null }>>())

// the same with FROM still works
const _from = await db.query(`insert into u (id, t_id) select id, t_id from u returning id`)
expectType<typeof _from>(toBe<Array<{ id: number }>>())

const _lite = sqlMigrations({ driver: sqliteMockDriver })
	.apply(`create table u (id integer primary key, t_id int);`)
	.database()
const _lret = await _lite.query(`insert into u (id, t_id) select 1, 2 returning id`)
expectType<typeof _lret>(toBe<Array<{ id: number }>>())
