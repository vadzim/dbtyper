// SQLT-86 (#431, #433, SKIPPED until the implementer turns it on): the Checks added in spec 0ffcb42 (first missing
// source named by 3914; a source re-created as a table or view) and 7494ba1 (3916 for RENAME COLUMN of a USING join
// column). Written exactly as verification/sqlite.md has them. A `.skip.ts` file is excluded from tsconfig.test.json;
// rename to `.test-d.ts` to run.
import { sqlMigrations, type GetApplyError, type GetQueryError } from "../../src/core/sql-database.ts"
import type { DbtyperError } from "../../src/dbtyper-error.ts"
import { sqliteMockDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

// SQLT-86 (#431): with several sources missing, 3914 names the first SQLite resolves (the view's own FROM item t,
// not the scalar subquery's u)
const _gone = sqlMigrations({ driver: sqliteMockDriver }).apply(
	`create table t (a text); create table u (b text); create view v as select (select b from u) as b, a from t; drop table u; drop table t;`,
)
expectType<GetQueryError<ReturnType<typeof _gone.database>, `select * from v`>>(
	toBe<DbtyperError<3914, "View v can no longer be read: no such table: main.t">>(),
)
// SQLT-86 (#431): re-created as a view (t) and as a table (u), both are read alike
const _back = sqlMigrations({ driver: sqliteMockDriver }).apply(
	`create table t (a text); create table u (b text); create view v as select (select b from u) as b, a from t; drop table u; drop table t; create view t as select 'x' as a; create table u (b text);`,
)
const _backRows = await _back.database().query(`select * from v`)
expectType<typeof _backRows>(toBe<{ b: string | null; a: string }[]>())

// SQLT-86 (#433): RENAME COLUMN of a column a view joins USING is 3916; DROP COLUMN of it stays 3913
const _using = sqlMigrations({ driver: sqliteMockDriver }).apply(
	`create table t (a text, x text); create table u (a text, y text); create view v as select x from t join u using (a);`,
)
expectType<GetApplyError<typeof _using, `alter table t rename column a to z`>>(
	toBe<DbtyperError<3916, "ALTER TABLE t RENAME COLUMN a: view v joins USING (a), which needs a in both tables">>(),
)
expectType<GetApplyError<typeof _using, `alter table t drop column a`>>(
	toBe<DbtyperError<3913, "ALTER TABLE t DROP COLUMN a: view v uses a">>(),
)
