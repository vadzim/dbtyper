// #334 (PGT-45, PGT-Q23): a set-returning JSON function needs its family's type, `jsonb_` jsonb and `json_` json (error 3651); an
// untyped string literal, NULL and a parameter are accepted.
import { sqlMigrations, type GetQueryError } from "../../src/core/sql-database.ts"
import type { DbtyperError } from "../../src/dbtyper-error.ts"
import { mockDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

const pg = sqlMigrations({ driver: mockDriver })
	.apply(`create table t (n integer not null, s text not null, b jsonb not null, j json not null);`)
	.database()
const _bad1 = `select jsonb_array_elements(n) as x from t` as const
const _bad2 = `select json_object_keys(s) as k from t` as const
const _bad3 = `select x from t, json_array_elements_text(s) as x` as const
expectType<GetQueryError<typeof pg, typeof _bad1>>(
	toBe<DbtyperError<3651, "jsonb_array_elements needs a jsonb argument, got integer">>(),
)
expectType<GetQueryError<typeof pg, typeof _bad2>>(
	toBe<DbtyperError<3651, "json_object_keys needs a json argument, got text">>(),
)
expectType<GetQueryError<typeof pg, typeof _bad3>>(
	toBe<DbtyperError<3651, "json_array_elements_text needs a json argument, got text">>(),
)
const _ok1 = await pg.query(`select jsonb_array_elements(b) as x from t`)
const _ok2 = await pg.query(`select jsonb_object_keys('{"a":1}') as k`)
const _ok3 = await pg.query(`select x from jsonb_array_elements('[1]') as x`)
const _ok4 = await pg.query(`select x from t, json_array_elements_text(j) as x`)
const _ok5 = await pg.query(`select jsonb_array_elements(s::jsonb) as x from t`)
const _bad7 = `select json_array_elements(b) as x from t` as const
expectType<GetQueryError<typeof pg, typeof _bad7>>(
	toBe<DbtyperError<3651, "json_array_elements needs a json argument, got jsonb">>(),
)
const _bad8 = `select jsonb_array_elements(j) as x from t` as const
expectType<GetQueryError<typeof pg, typeof _bad8>>(
	toBe<DbtyperError<3651, "jsonb_array_elements needs a jsonb argument, got json">>(),
)
const _ok6 = await pg.query(`select jsonb_object_keys(null) as k`)
const _ok9 = await pg.query(`select jsonb_object_keys(:p) as k`, { p: "{}" })
