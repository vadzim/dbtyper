// SQLT-86 (#423, SKIPPED until the implementer turns it on): the two Checks added in spec ea6e176. Written exactly as
// verification/sqlite.md has them. A `.skip.ts` file is excluded from tsconfig.test.json; rename to `.test-d.ts` to run.
// SQLT-84 (sixth and later duplicate column name left out of the row type): ea6e176 adds no Check for it, so none here.
import { sqlMigrations, type GetApplyError, type GetQueryError } from "../../src/core/sql-database.ts"
import type { DbtyperError } from "../../src/dbtyper-error.ts"
import { sqliteMockDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

// SQLT-86: a set-operation arm of a view that no longer fits: 3914 takes SQLite's text, as 3915 does
const _u = sqlMigrations({ driver: sqliteMockDriver }).apply(
	`create table t (a text); create table u (a text); create view v as select * from t union all select * from u; alter table t add column b text;`,
)
expectType<GetQueryError<ReturnType<typeof _u.database>, `select * from v`>>(
	toBe<
		DbtyperError<
			3914,
			"View v can no longer be read: SELECTs to the left and right of UNION ALL do not have the same number of result columns"
		>
	>(),
)

// SQLT-86: a view whose table was dropped and not re-created: 3914 "no such table: main.t"; later RENAME COLUMN
// (and RENAME TO / DROP COLUMN) of another table: 3915; ADD COLUMN: applied
const _d = sqlMigrations({ driver: sqliteMockDriver }).apply(
	`create table o (p text); create table t (a text); create view v as select a from t; drop table t;`,
)
expectType<GetQueryError<ReturnType<typeof _d.database>, `select * from v`>>(
	toBe<DbtyperError<3914, "View v can no longer be read: no such table: main.t">>(),
)
expectType<GetApplyError<typeof _d, `alter table o rename column p to q`>>(
	toBe<DbtyperError<3915, "ALTER TABLE o: view v can no longer be read: no such table: main.t">>(),
)
expectType<GetApplyError<typeof _d, `alter table o add column z text`>>(toBe<null>())
