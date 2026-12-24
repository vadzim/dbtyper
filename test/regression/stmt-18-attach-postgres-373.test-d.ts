// Regression (#373): STMT-18 on PostgreSQL: `ATTACH` and `DETACH` are the other-dialect error dbtyper:1901, not the
// unknown keyword 1930.
import { sqlMigrations, type GetApplyError } from "../../src/core/sql-database.ts"
import type { DbtyperError } from "../../src/dbtyper-error.ts"
import { mockDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

const _migrations = sqlMigrations({ driver: mockDriver })
type Mig<S extends string> = GetApplyError<typeof _migrations, S>

expectType<Mig<"attach database 'x' as y">>(
	toBe<DbtyperError<1901, "ATTACH is SQLite-only; this database is PostgreSQL">>(),
)
expectType<Mig<"detach database y">>(toBe<DbtyperError<1901, "DETACH is SQLite-only; this database is PostgreSQL">>())
