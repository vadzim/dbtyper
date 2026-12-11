// #311: a schema-qualified name whose schema exists but whose table does not is an unknown table (2200, named with
// its schema), with the table one edit away suggested (2222); an unknown schema stays 2207.
import { sqlMigrations, type GetQueryError } from "../../src/core/sql-database.ts"
import type { DbtyperError } from "../../src/dbtyper-error.ts"
import { mockDriver, sqliteDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

const pg = sqlMigrations({ driver: mockDriver })
	.apply(
		`create schema shop;
		create table shop.orders (id integer primary key, total integer not null);
		create table shop.customers (id integer primary key);`,
	)
	.database()

// FROM, JOIN
const typo = `select id from shop.ordrs` as const
expectType<GetQueryError<typeof pg, typeof typo>>(
	toBe<DbtyperError<2222, "Unknown table shop.ordrs in FROM; did you mean shop.orders?">>(),
)
// @ts-expect-error: 2222
pg.query(typo)
const _far = `select id from shop.invoices` as const
expectType<GetQueryError<typeof pg, typeof _far>>(toBe<DbtyperError<2200, "Unknown table shop.invoices in FROM">>())
const _join = `select o.id from shop.orders o join shop.custmers c on c.id = o.id` as const
expectType<GetQueryError<typeof pg, typeof _join>>(
	toBe<DbtyperError<2222, "Unknown table shop.custmers in FROM; did you mean shop.customers?">>(),
)
// INSERT, UPDATE, DELETE
const _insert = `insert into shop.ordes (id, total) values (1, 2)` as const
expectType<GetQueryError<typeof pg, typeof _insert>>(
	toBe<DbtyperError<2222, "Unknown table shop.ordes in INSERT INTO; did you mean shop.orders?">>(),
)
const _update = `update shop.nope set total = 1` as const
expectType<GetQueryError<typeof pg, typeof _update>>(toBe<DbtyperError<2200, "Unknown table shop.nope in UPDATE">>())
const _delete = `delete from shop.ordrs` as const
expectType<GetQueryError<typeof pg, typeof _delete>>(
	toBe<DbtyperError<2222, "Unknown table shop.ordrs in DELETE FROM; did you mean shop.orders?">>(),
)
// an unknown schema is still 2207
const _ghost = `select id from ghost.orders` as const
expectType<GetQueryError<typeof pg, typeof _ghost>>(toBe<DbtyperError<2207, "Unknown schema or table ghost in FROM">>())

// SQLite: the schema main
const _lite = sqlMigrations({ driver: sqliteDriver }).apply(`create table orders (id integer primary key);`).database()
const _liteTypo = `select id from main.ordrs` as const
expectType<GetQueryError<typeof _lite, typeof _liteTypo>>(
	toBe<DbtyperError<2222, "Unknown table main.ordrs in FROM; did you mean main.orders?">>(),
)
