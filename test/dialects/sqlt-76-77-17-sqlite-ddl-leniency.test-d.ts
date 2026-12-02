// SQLT-76: CORE-17 does not hold on SQLite: a REFERENCES target that does not exist (yet, or never) is accepted.
// SQLT-77: a TEXT DEFAULT on an INTEGER / REAL / NUMERIC column is accepted, STRICT tables too.
// SQLT-17: the SERIAL message (see test/sqlite/sqlt-11-16-17-errors.test-d.ts).
import { sqlMigrations, type GetApplyError, type GetQueryError } from "../../src/core/sql-database.ts"
import type { DbtyperError } from "../../src/dbtyper-error.ts"
import { mockDriver, sqliteMockDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

type Code<E> = E extends DbtyperError<infer C, string> ? C : E

const lite = sqlMigrations({ driver: sqliteMockDriver })
const _pg = sqlMigrations({ driver: mockDriver })

// Check SQLT-76
const _fwd = lite
	.apply(
		`create table a (id integer primary key, b_id integer references b (id)); create table b (id integer primary key)`,
	)
	.database()
const _bId = await _fwd.query(`select b_id from a`)
expectType<typeof _bId>(toBe<{ b_id: number | null }[]>())
expectType<GetApplyError<typeof lite, `create table c (x integer references never_created (id))`>>(toBe<null>())
// drizzle-kit's alphabetical order: a table constraint and an ALTER … ADD COLUMN … REFERENCES too
expectType<
	GetApplyError<
		typeof lite,
		`create table a (id integer primary key, b_id integer, foreign key (b_id) references b (id))`
	>
>(toBe<null>())
expectType<
	GetApplyError<
		typeof lite,
		`create table a (id integer primary key); alter table a add column z integer references zz (id)`
	>
>(toBe<null>())
// Check CORE-17 / SQLT-76: PostgreSQL keeps the error
expectType<GetApplyError<typeof _pg, `create table a (id integer primary key, b_id integer references b (id))`>>(
	toBe<DbtyperError<2200, "Unknown table b in REFERENCES">>(),
)
expectType<
	GetApplyError<
		typeof _pg,
		`create table b (id integer primary key); create table a (id integer primary key, b_id integer references b (id))`
	>
>(toBe<null>())
expectType<
	GetApplyError<
		typeof _pg,
		`create table b (id integer primary key); create table a (id integer primary key, b_id integer references b (nope))`
	>
>(toBe<DbtyperError<2300, "Unknown column nope in REFERENCES">>())

// Check SQLT-77
const _m = lite
	.apply(
		`create table m (id integer primary key, created_ts bigint not null default (strftime('%s', 'now')), r real default ('1.5'), n numeric default 'x')`,
	)
	.database()
const _ts = await _m.query(`select created_ts from m`)
expectType<typeof _ts>(toBe<{ created_ts: number }[]>())
const _ins = await _m.query(`insert into m (r) values (2.5)`) // created_ts is optional
expectType<typeof _ins>(toBe<[]>())
const _s = lite
	.apply(`create table s (id integer primary key, ts integer not null default (strftime('%s', 'now'))) strict`)
	.database()
const _sts = await _s.query(`select ts from s`)
expectType<typeof _sts>(toBe<{ ts: number }[]>())
// SQLT-43 still checks INSERT values
expectType<Code<GetQueryError<typeof _m, `insert into m (created_ts) values ('x')`>>>(toBe<2510>())
// PostgreSQL keeps CORE-16
expectType<Code<GetApplyError<typeof _pg, `create table t (age integer default 'x')`>>>(toBe<2507>())
