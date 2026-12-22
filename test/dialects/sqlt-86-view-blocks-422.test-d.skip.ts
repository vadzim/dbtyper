// SQLT-86 (#422), written before the feature (METHOD 6.5); skipped (the `.skip.ts` name keeps it out of
// tsconfig.test.json) until #422 builds it: rename it to `.test-d.ts` then. The two Checks added to SQLT-86 in
// verification/sqlite.md by spec 38a5412: a CTE column list (3914) and a broken view blocking later ALTERs (3915).
import { sqlMigrations, type GetApplyError, type GetQueryError } from "../../src/core/sql-database.ts"
import type { DbtyperError } from "../../src/dbtyper-error.ts"
import { sqliteMockDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

// Check SQLT-86: a CTE column list narrower than the `*` under it: ADD COLUMN is applied, reading the view is 3914
const _cte = sqlMigrations({ driver: sqliteMockDriver })
	.apply(
		`create table t (a text, b text);
		 create view v as with c (x, y) as (select * from t) select x from c;`,
	)
	.apply(`alter table t add column z text;`)
	.database()
expectType<GetQueryError<typeof _cte, `select * from v`>>(
	toBe<DbtyperError<3914, "View v can no longer be read: table c has 3 values for 2 columns">>(),
)

// Check SQLT-86: a view broken by a set-op arm blocks RENAME TO / RENAME COLUMN / DROP COLUMN of any table (3915),
// naming the view; ADD COLUMN is applied
const _broken = sqlMigrations({ driver: sqliteMockDriver })
	.apply(
		`create table o (p text, r text);
		 create table t (a text);
		 create table u (a text);
		 create view v as select * from t union select * from u;`,
	)
	.apply(`alter table t add column b text;`)
type Msg =
	"ALTER TABLE o: view v can no longer be read: SELECTs to the left and right of UNION do not have the same number of result columns"
expectType<GetApplyError<typeof _broken, `alter table o rename column p to q`>>(toBe<DbtyperError<3915, Msg>>())
expectType<GetApplyError<typeof _broken, `alter table o drop column r`>>(toBe<DbtyperError<3915, Msg>>())
expectType<GetApplyError<typeof _broken, `alter table o rename to o2`>>(toBe<DbtyperError<3915, Msg>>())
expectType<GetApplyError<typeof _broken, `alter table o add column s text`>>(toBe<null>())

// Check SQLT-86: with a view's own column list in place of the union view, the same ALTERs are applied
const _own = sqlMigrations({ driver: sqliteMockDriver })
	.apply(
		`create table o (p text, r text);
		 create table t (a text);
		 create view v (x) as select * from t;`,
	)
	.apply(`alter table t add column b text;`)
expectType<GetApplyError<typeof _own, `alter table o rename column p to q`>>(toBe<null>())
expectType<GetApplyError<typeof _own, `alter table o drop column r`>>(toBe<null>())
expectType<GetApplyError<typeof _own, `alter table o rename to o2`>>(toBe<null>())
expectType<GetApplyError<typeof _own, `alter table o add column s text`>>(toBe<null>())

// Check SQLT-86: with two broken views, 3915 names the first one in creation order
const _two = sqlMigrations({ driver: sqliteMockDriver })
	.apply(
		`create table o (p text, r text);
		 create table t (a text);
		 create table u (a text);
		 create view v as select * from t union select * from u;
		 create view w as select * from u union select * from t;`,
	)
	.apply(`alter table t add column b text;`)
expectType<GetApplyError<typeof _two, `alter table o drop column r`>>(toBe<DbtyperError<3915, Msg>>())
