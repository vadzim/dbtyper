// #309 (SQLT-40, PGT-24): in ON CONFLICT DO UPDATE an unqualified column is the target row in SQLite (`excluded.x` the
// proposed one), so `set value = value + 1` is valid there; PostgreSQL rejects it as ambiguous (3404).
import { sqlMigrations, type GetQueryError } from "../../src/core/sql-database.ts"
import type { DbtyperError } from "../../src/dbtyper-error.ts"
import { mockDriver, sqliteDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

const schema = `create table kv (key text primary key, value integer not null, note text);`
const lite = sqlMigrations({ driver: sqliteDriver }).apply(schema).database()
const pg = sqlMigrations({ driver: mockDriver }).apply(schema).database()

// SQLT-40: SET and WHERE of DO UPDATE read the target row unqualified
const _inc = await lite.query(
	`insert into kv (key, value) values (?, 1) on conflict (key) do update set value = value + 1 where value < 10 returning value`,
	["a"],
)
expectType<typeof _inc>(toBe<Array<{ value: number }>>())
const _mixed = await lite.query(
	`insert into kv (key, value, note) values ('a', 1, 'n') on conflict (key) do update set value = value + excluded.value, note = coalesce(note, excluded.note)`,
)
expectType<typeof _mixed>(toBe<[]>())
// the target row's columns keep their types: value is INTEGER, note TEXT
// @ts-expect-error: note is TEXT, value is INTEGER
lite.query(`insert into kv (key, value) values ('a', 1) on conflict (key) do update set value = note`)

// PGT-24: PostgreSQL sees both the target and excluded, so an unqualified name is ambiguous
const pgAmbiguous =
	`insert into kv (key, value) values ('a', 1) on conflict (key) do update set value = value + 1` as const
expectType<GetQueryError<typeof pg, typeof pgAmbiguous>>(
	toBe<DbtyperError<3404, "Ambiguous unqualified column value">>(),
)
// @ts-expect-error: 3404 on PostgreSQL
pg.query(pgAmbiguous)
const _pgQualified = await pg.query(
	`insert into kv (key, value) values ('a', 1) on conflict (key) do update set value = kv.value + excluded.value`,
)
expectType<typeof _pgQualified>(toBe<[]>())
