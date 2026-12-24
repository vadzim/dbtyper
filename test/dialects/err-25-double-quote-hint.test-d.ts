// ERR-25: an unknown column written in double quotes gets the hint that double quotes are identifiers.
import { sqlMigrations, type GetApplyError, type GetQueryError } from "../../src/core/sql-database.ts"
import type { DbtyperError } from "../../src/dbtyper-error.ts"
import { mockDriver, sqliteMockDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

const ddl = `create table items (id text not null, kind text)`
const _lite = sqlMigrations({ driver: sqliteMockDriver }).apply(ddl)
const _pg = sqlMigrations({ driver: mockDriver }).apply(ddl).database()

// Check ERR-25
expectType<GetQueryError<ReturnType<typeof _lite.database>, `insert into items (id) values ("internal")`>>(
	toBe<
		DbtyperError<
			2300,
			"Unknown column internal in INSERT VALUES; double quotes are identifiers; use single quotes for strings"
		>
	>(),
)
expectType<GetQueryError<typeof _pg, `select id from items where id = "x"`>>(
	toBe<
		DbtyperError<2300, "Unknown column x in WHERE; double quotes are identifiers; use single quotes for strings">
	>(),
)
expectType<GetQueryError<typeof _pg, `select ghost from items`>>(
	toBe<DbtyperError<2300, "Unknown column ghost in SELECT list">>(),
)
// in a migration too (pingvin-share's seed statements)
expectType<GetApplyError<typeof _lite, `insert into items (id, kind) values ('a', "Internal")`>>(
	toBe<
		DbtyperError<
			2300,
			"Unknown column internal in INSERT VALUES; double quotes are identifiers; use single quotes for strings"
		>
	>(),
)
