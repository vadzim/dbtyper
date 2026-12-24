// SQLT-86 (#415), written before the feature (METHOD 6.5); skipped (the `.skip.ts` name keeps it out of
// tsconfig.test.json) until #415 builds it: rename it to `.test-d.ts` then. Checks of SQLT-86 in verification/sqlite.md,
// and SCHEMA-Q6 for the re-created table.
import { sqlMigrations, type GetApplyError, type GetQueryError } from "../../src/core/sql-database.ts"
import type { DbtyperError } from "../../src/dbtyper-error.ts"
import { sqliteMockDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

type T = string | null

// Check SQLT-86: RENAME COLUMN through a view-over-a-subquery is 3912; DROP COLUMN of a column a view names is 3913
const base = sqlMigrations({ driver: sqliteMockDriver }).apply(
	`create table t (id integer primary key, a text, b integer);
	 create view v as select a from (select a from t) x;`,
)
expectType<GetApplyError<typeof base, `alter table t rename column a to z`>>(
	toBe<DbtyperError<3912, "ALTER TABLE t RENAME COLUMN a: view v reads a through a view, CTE or subquery">>(),
)
const _withU = base.apply(`create view u as select id from t where b > 0;`)
expectType<GetApplyError<typeof _withU, `alter table t drop column b`>>(
	toBe<DbtyperError<3913, "ALTER TABLE t DROP COLUMN b: view u uses b">>(),
)

// Check SQLT-86: ADD COLUMN under a `*` view with a column list is applied; reading the view is 3914
const _listed = sqlMigrations({ driver: sqliteMockDriver })
	.apply(
		`create table t (a text, b text);
		 create view v (x, y) as select * from t;`,
	)
	.apply(`alter table t add column c text;`)
	.database()
expectType<GetQueryError<typeof _listed, `select * from v`>>(
	toBe<DbtyperError<3914, "View v can no longer be read: expected 2 columns but got 3">>(),
)

// Check SQLT-86 (SCHEMA-Q6): DROP TABLE and re-CREATE TABLE: the `*` view takes the new columns, the named one fails
const recreated = sqlMigrations({ driver: sqliteMockDriver })
	.apply(
		`create table t (a text);
		 create view v as select * from t;
		 create view w as select a from t;
		 drop table t;
		 create table t (q integer, r text);`,
	)
	.database()
const _v = await recreated.query(`select * from v`)
expectType<typeof _v>(toBe<{ q: number | null; r: T }[]>())
expectType<GetQueryError<typeof recreated, `select * from w`>>(
	toBe<DbtyperError<3914, "View w can no longer be read: no such column: a">>(),
)
