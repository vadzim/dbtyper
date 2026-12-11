// #253, STMT-3 in a SQLite chain: SQLite's fallback keywords (`row`, `column`, `window`, …) are unquoted names there,
// as in real SQLite; `index`, `transaction`, `nothing`, `collate` are not (SQLite: syntax error).
import { sqlMigrations, type GetApplyError, type GetQueryError } from "../../src/core/sql-database.ts"
import { mockDriver, sqliteMockDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

type Code<E> = E extends { __sql_parser_error_code__: infer C } ? C : E

const db = sqlMigrations({ driver: sqliteMockDriver })
	.apply(
		`create table messages_crdt (id integer primary key, dataset text, row text, column text not null);
		 create index messages_crdt_row on messages_crdt (dataset, row, column);
		 create table w (id integer primary key, rows int, window int, over int, offset int, do int, like text, end int);`,
	)
	.database()

// STMT-3 (#253): the CRDT message table of Actual Budget
const _crdt = await db.query(`select row, column from messages_crdt where row = 'a' and column like 'b%'`)
expectType<typeof _crdt>(toBe<Array<{ row: string; column: string }>>()) // CORE-32
const _w = await db.query(
	`select rows, window, over, offset, do, like, end from w where end > 0 order by offset limit 1 offset 2`,
)
expectType<typeof _w>(
	toBe<
		Array<{
			rows: number | null
			window: number | null
			over: number | null
			offset: number | null
			do: number | null
			like: string | null
			end: number // CORE-32
		}>
	>(),
)
const _ins = await db.query(`insert into messages_crdt (id, row, column) values (1, 'r', 'c') returning row`)
expectType<typeof _ins>(toBe<Array<{ row: string | null }>>())

// the keywords keep their grammar meaning
const _kw = await db.query(
	`select case when like like 'a%' then 1 else 0 end as k, count(*) over (order by id rows between unbounded preceding and current row) as n from w window x as (order by id) limit 1 offset 1`,
)
expectType<typeof _kw>(toBe<Array<{ k: number; n: number }>>())

// #253: words SQLite rejects as names are rejected (#281: 1227, which says to quote them)
const _base = sqlMigrations({ driver: sqliteMockDriver }).apply(`create table t (id integer primary key);`)
expectType<Code<GetApplyError<typeof _base, `create table a (id integer primary key, index text);`>>>(toBe<1227>())
expectType<Code<GetApplyError<typeof _base, `create table a (id integer primary key, transaction text);`>>>(
	toBe<1227>(),
)
expectType<Code<GetApplyError<typeof _base, `create table a (id integer primary key, nothing text);`>>>(toBe<1227>())
expectType<Code<GetApplyError<typeof _base, `create table a (id integer primary key, collate text);`>>>(toBe<1227>())

// PostgreSQL keeps its own list: `index` is a name, `row` is not (STMT-3)
const _pg = sqlMigrations({ driver: mockDriver }).apply(`create table t (id int primary key, index text);`)
expectType<GetQueryError<ReturnType<typeof _pg.database>, `select index from t`>>(toBe<null>())
expectType<Code<GetApplyError<typeof _pg, `create table a (id int primary key, row text);`>>>(toBe<1206>())
