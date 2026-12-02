// #281 (PGT-24, FN-1, PGT-45): PostgreSQL's operators as rows (results unchanged), bare `current_schema`, and the
// `*_array_elements_text` functions nullable (a JSON null element is SQL NULL).
import { sqlMigrations, type GetQueryError } from "../../src/core/sql-database.ts"
import type { DbtyperError } from "../../src/dbtyper-error.ts"
import { mockDriver, sqliteMockDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

type Code<E> = E extends DbtyperError<infer C, string> ? C : E

const db = sqlMigrations({ driver: mockDriver })
	.apply(`create table t (id int primary key, j jsonb not null, n jsonb, tags text[] not null, s text not null);`)
	.database()

// PGT-24: json paths, containment, key tests, concatenation and deletion, as before the move to rows (the jsonb
// results themselves: pgt-24-jsonb-concat-delete-242.test-d.ts)
const _ops = await db.query(
	`select j ->> 'a' as b, j @> '{"a":1}' as c, n ? 'k' as d, tags && tags as e, s || 1 as i, tags @> tags as k from t`,
)
expectType<typeof _ops>(
	toBe<{ b: string | null; c: boolean; d: boolean | null; e: boolean; i: string; k: boolean }[]>(),
)
await db.query(`select j -> 'a' as a, j || '{"b":2}' as f, j - 'a' as g, n - 1 as h, j #> '{a}' as l from t`)
expectType<Code<GetQueryError<typeof db, `select j - true as x from t`>>>(toBe<2501>())
expectType<Code<GetQueryError<typeof db, `select tags || s as x from t`>>>(toBe<2801>())

// PGT-45: `current_schema` without parentheses, as PostgreSQL reads it; with arguments it is an error
const _schema = await db.query(`select current_schema, current_schema() as c from t where current_schema = 'public'`)
expectType<typeof _schema>(toBe<{ current_schema: string; c: string }[]>())
expectType<Code<GetQueryError<typeof db, `select current_schema(1) as c`>>>(toBe<3600>())

// PGT-45: a JSON `null` element of the array comes back as SQL NULL
const _elems = await db.query(`select jsonb_array_elements_text(j) as x, json_array_elements_text(j::json) as y from t`)
expectType<typeof _elems>(toBe<{ x: string | null; y: string | null }[]>())

// SQLite has no `current_schema`: still an unknown column
const _lite = sqlMigrations({ driver: sqliteMockDriver }).apply(`create table t (id integer primary key);`).database()
expectType<Code<GetQueryError<typeof _lite, `select current_schema from t`>>>(toBe<2300>())
