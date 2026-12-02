// SQLT-82, FN-56 (SQLT-53), SQLT-52, PGT-52 (spec PR #42, #299): the SQLite JSONB functions are BLOBs; PostgreSQL
// constructs stay errors in a SQLite chain. The Check lines of verification/sqlite.md, functions.md and postgres.md.
import { sqlMigrations, type GetQueryError } from "../../src/core/sql-database.ts"
import { mockDriver, sqliteDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

type Code<E> = E extends { __sql_parser_error_code__: infer C } ? C : E

const lite = sqlMigrations({ driver: sqliteDriver })
	.apply(`create table users (id integer primary key, name text not null, email text);`)
	.database()
const _pg = sqlMigrations({ driver: mockDriver }).apply(`create table users (id integer primary key);`).database()

const _jsonb = await lite.query(
	`select jsonb('{"a":1}') as j, jsonb_set(email, '$.a', 1) as k, jsonb_remove(email, '$.a') as r, jsonb_patch(email, '{}') as p, jsonb_array(email) as a, jsonb_object('k', email) as o from users`,
)
expectType<typeof _jsonb>(
	toBe<
		{
			j: Uint8Array
			k: Uint8Array | null
			r: Uint8Array | null
			p: Uint8Array | null
			a: Uint8Array
			o: Uint8Array
		}[]
	>(),
)
const _more = await lite.query(
	`select jsonb_insert(email, '$.a', 1) as i, jsonb_replace(email, '$.a', 2) as r from users`,
)
expectType<typeof _more>(toBe<{ i: Uint8Array | null; r: Uint8Array | null }[]>())
const _param = await lite.query(`select jsonb_set(email, :path, :v) as k from users`, { path: "$.a", v: 1 })
expectType<typeof _param>(toBe<{ k: Uint8Array | null }[]>())
// PostgreSQL has no jsonb_remove
expectType<Code<GetQueryError<typeof _pg, `select jsonb_remove('{}'::jsonb, 'a')`>>>(toBe<3619>())

// FN-56: ARRAY(subquery) is PostgreSQL-only
expectType<Code<GetQueryError<typeof lite, `select array(select id from users) as x`>>>(toBe<1900>())
// PGT-52 / SQLT-52: starts_with is PostgreSQL's
expectType<Code<GetQueryError<typeof lite, `select starts_with(name, 'a') from users`>>>(toBe<3619>())
