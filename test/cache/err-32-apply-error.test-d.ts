// Check ERR-32 (type level; spec verification/errors.md at b5ea784): the dbtyper error of a migration's `apply` argument that
// the TS2769 text carries is the one `GetApplyError` gives: `alter table no_such_table add column x integer` -> 3203 "Table
// does not exist", with no cache. That TS2769 is the code of the `apply` line itself is checked on the installed package in
// cache-1-6-cli.pack.test.skip.ts (the cache lives in node_modules). Skipped until #457 is implemented: rename to .test-d.ts.
import { sqlMigrations, type GetApplyError } from "../../src/core/sql-database.ts"
import type { DbtyperError } from "../../src/dbtyper-error.ts"
import { mockDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

const base = sqlMigrations({ driver: mockDriver }).apply(`create table t (id integer not null primary key);`)

// Check ERR-32: the message and code of GetApplyError
expectType<GetApplyError<typeof base, `alter table no_such_table add column x integer`>>(
	toBe<DbtyperError<3203, "Table does not exist">>(),
)

// Check ERR-32: the apply argument is an error; whichever TS error carries it (TS2345 or TS2769), it is an error with the dbtyper text
// @ts-expect-error 3203
base.apply(`alter table no_such_table add column x integer`)
