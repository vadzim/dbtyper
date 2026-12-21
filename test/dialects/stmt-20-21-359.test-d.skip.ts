// #359 CHECK FAILS STMT-20: stream of a skipped statement must say "; dbtyper does not type PRAGMA, use streamUntyped";
// the type-level message is only "stream() requires a row-returning statement (SELECT or RETURNING clause)".
// CHECK FAILS STMT-21: `create;` must be `Expected what to create (TABLE, VIEW, INDEX, …)`; dbtyper says "Expected what to CREATE (...)".
import { sqlMigrations, type GetQueryError, type GetStreamError } from "../../src/core/sql-database.ts"
import type { DbtyperError } from "../../src/dbtyper-error.ts"
import { mockDriver, sqliteMockDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

const _lite = sqlMigrations({ driver: sqliteMockDriver }).apply(`create table users (id integer not null);`).database()
const _pg = sqlMigrations({ driver: mockDriver }).apply(`create table users (id integer not null);`).database()
expectType<GetStreamError<typeof _lite, "pragma table_info(users)">>(
	toBe<
		DbtyperError<
			3501,
			"stream() requires a row-returning statement (SELECT or RETURNING clause); dbtyper does not type PRAGMA, use streamUntyped"
		>
	>(),
)
expectType<GetStreamError<typeof _pg, "explain select 1">>(
	toBe<
		DbtyperError<
			3501,
			"stream() requires a row-returning statement (SELECT or RETURNING clause); dbtyper does not type EXPLAIN, use streamUntyped"
		>
	>(),
)
expectType<GetQueryError<typeof _pg, "create;">>(
	toBe<DbtyperError<1934, "Expected what to create (TABLE, VIEW, INDEX, …)">>(),
)
