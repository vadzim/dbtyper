// Check SQLT-37 (verification/sqlite.md, spec 493bc57, #436): SQLite rejects OFFSET without LIMIT or before it, so it is
// dbtyper:1900 like other PostgreSQL-only forms; `limit 2 offset 1` is accepted. SKIPPED: the implementer of #436 turns it on.
import { sqlMigrations, type GetQueryError } from "../../src/core/sql-database.ts"
import { sqliteMockDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

type Code<E> = E extends { __sql_parser_error_code__: infer C } ? C : E

const lite = sqlMigrations({ driver: sqliteMockDriver }).apply(
	`create table users (id integer primary key, name text not null, email text, score real);`,
)

// Check SQLT-37: OFFSET without LIMIT, and OFFSET before LIMIT, are 1900
expectType<Code<GetQueryError<typeof lite, `select id from users offset 1`>>>(toBe<1900>())
expectType<Code<GetQueryError<typeof lite, `select id from users offset 1 limit 2`>>>(toBe<1900>())

// Check SQLT-37: LIMIT then OFFSET is accepted
const _ok = await lite.database().query(`select id from users limit 2 offset 1`)
expectType<typeof _ok>(toBe<{ id: number }[]>())
