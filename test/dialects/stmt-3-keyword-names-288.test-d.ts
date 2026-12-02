// STMT-3 (#288): words PostgreSQL does not reserve are names in the places still missing them: an `ON CONFLICT (key)`
// target, a CTE named `view` or `key`, an alias `AS rows`.
import { sqlMigrations } from "../../src/core/sql-database.ts"
import { mockDriver, sqliteMockDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

const db = sqlMigrations({ driver: mockDriver })
	.apply(
		`create table kv (key text primary key, value text not null);
		 insert into kv (key, value) values ('a', 'b') on conflict (key) do update set value = excluded.value;
		 create view kw as select 1 as rows;`,
	)
	.database()

const _upsert = await db.query(
	`insert into kv (key, value) values ('a', 'b') on conflict (key) do update set value = excluded.value returning key`,
)
expectType<typeof _upsert>(toBe<{ key: string }[]>())
const _view = await db.query(`with view as (select 1 as id) select id from view`)
expectType<typeof _view>(toBe<{ id: number }[]>())
const _key = await db.query(`with key as (select 1 as id) select key.id from key`)
expectType<typeof _key>(toBe<{ id: number }[]>())
const _rows = await db.query(`select rows from kw`)
expectType<typeof _rows>(toBe<{ rows: number }[]>())
const _alias = await db.query(`select count(*) as rows from kv`)
expectType<typeof _alias>(toBe<{ rows: string }[]>())

// the same words in a SQLite chain (SQLite takes them as names too)
const lite = sqlMigrations({ driver: sqliteMockDriver })
	.apply(
		`create table kv (key text primary key, value text not null);
		 insert into kv (key, value) values ('a', 'b') on conflict (key) do update set value = excluded.value;`,
	)
	.database()
const _liteView = await lite.query(`with view as (select 1 as id) select id from view`)
expectType<typeof _liteView>(toBe<{ id: number }[]>())
