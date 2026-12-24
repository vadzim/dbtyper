// SQLT-86 (#428, a #424 review BUG each): a SQLite view names the columns of its `JOIN … USING (…)` and of its LIMIT,
// so an ALTER that SQLite rejects because of them is a compile error, as for any other column a view names. The same
// chains run on real SQLite in test/runtime/sqlt-86-view-using-limit-428.test.ts.
import { sqlMigrations, type GetApplyError } from "../../src/core/sql-database.ts"
import type { DbtyperError } from "../../src/dbtyper-error.ts"
import { sqliteMockDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

// SQLT-86: DROP COLUMN of a column a view names in USING (on either side) is 3913; RENAME COLUMN of one is rejected
// too (SQLite: "cannot join using column a - column not present in both tables"), 3916 since spec 7494ba1 (#433)
const _using = sqlMigrations({ driver: sqliteMockDriver }).apply(
	`create table u (a text, n integer); create table w (a text, m integer); create view v as select u.n from u join w using (a);`,
)
expectType<GetApplyError<typeof _using, `alter table u drop column a`>>(
	toBe<DbtyperError<3913, "ALTER TABLE u DROP COLUMN a: view v uses a">>(),
)
expectType<GetApplyError<typeof _using, `alter table w drop column a`>>(
	toBe<DbtyperError<3913, "ALTER TABLE w DROP COLUMN a: view v uses a">>(),
)
expectType<GetApplyError<typeof _using, `alter table u rename column a to z`>>(
	toBe<DbtyperError<3916, "ALTER TABLE u RENAME COLUMN a: view v joins USING (a), which needs a in both tables">>(),
)
expectType<GetApplyError<typeof _using, `alter table w rename column a to z`>>(
	toBe<DbtyperError<3916, "ALTER TABLE w RENAME COLUMN a: view v joins USING (a), which needs a in both tables">>(),
)
// SQLT-86: the other columns stay free, and a NATURAL JOIN names none (SQLite joins on what the sides share then)
expectType<GetApplyError<typeof _using, `alter table w drop column m`>>(toBe<null>())
const _natural = sqlMigrations({ driver: sqliteMockDriver }).apply(
	`create table u (a text, n integer); create table w (a text, m integer); create view v as select u.n from u natural join w;`,
)
expectType<GetApplyError<typeof _natural, `alter table u rename column a to z`>>(toBe<null>())

// SQLT-86: DROP COLUMN of a column a view names in its LIMIT or OFFSET (here in a subquery) is 3913
const _limit = sqlMigrations({ driver: sqliteMockDriver }).apply(
	`create table u (a text, n integer, k integer); create view v as select a from u limit (select max(n) from u) offset (select min(k) from u);`,
)
expectType<GetApplyError<typeof _limit, `alter table u drop column n`>>(
	toBe<DbtyperError<3913, "ALTER TABLE u DROP COLUMN n: view v uses n">>(),
)
expectType<GetApplyError<typeof _limit, `alter table u drop column k`>>(
	toBe<DbtyperError<3913, "ALTER TABLE u DROP COLUMN k: view v uses k">>(),
)
const _limitRows = await _limit.database().query(`select * from v`)
expectType<typeof _limitRows>(toBe<{ a: string | null }[]>())
// SQLT-86: also LIMIT with a comma and the paging of a set operation
const _comma = sqlMigrations({ driver: sqliteMockDriver }).apply(
	`create table u (a text, n integer); create view v as select a from u limit 1, (select max(n) from u);`,
)
expectType<GetApplyError<typeof _comma, `alter table u drop column n`>>(
	toBe<DbtyperError<3913, "ALTER TABLE u DROP COLUMN n: view v uses n">>(),
)
const _compound = sqlMigrations({ driver: sqliteMockDriver }).apply(
	`create table u (a text, n integer); create table w (b text); create view v as select a from u union select b from w limit (select max(n) from u);`,
)
expectType<GetApplyError<typeof _compound, `alter table u drop column n`>>(
	toBe<DbtyperError<3913, "ALTER TABLE u DROP COLUMN n: view v uses n">>(),
)

// SQLT-86: USING after a chain, and over a subquery: the item SQLite binds the column to is named; an item left of the
// join that SQLite does not bind it to is not
const _chain = sqlMigrations({ driver: sqliteMockDriver }).apply(
	`create table u (a text, n integer); create table w (a text, m integer); create table x (a text, q integer); create view v as select u.n from u join w on u.n = w.m join x using (a);`,
)
expectType<GetApplyError<typeof _chain, `alter table x drop column a`>>(
	toBe<DbtyperError<3913, "ALTER TABLE x DROP COLUMN a: view v uses a">>(),
)
expectType<GetApplyError<typeof _chain, `alter table w drop column a`>>(toBe<null>())
const _sub = sqlMigrations({ driver: sqliteMockDriver }).apply(
	`create table u (a text, n integer); create table x (a text, q integer); create view s as select n from (select * from u) b join x using (a);`,
)
expectType<GetApplyError<typeof _sub, `alter table u rename column a to z`>>(
	toBe<DbtyperError<3916, "ALTER TABLE u RENAME COLUMN a: view s joins USING (a), which needs a in both tables">>(),
)

// SQLT-86: with two views that use the column, 3913 and 3916 name the first in creation order, as SQLite does (and
// whatever the TypeScript version)
const _vFirst = sqlMigrations({ driver: sqliteMockDriver }).apply(
	`create table u (a text, n integer); create table x (a text, q integer); create view v as select u.n from u join x using (a); create view s as select n from u where a is null;`,
)
expectType<GetApplyError<typeof _vFirst, `alter table u drop column a`>>(
	toBe<DbtyperError<3913, "ALTER TABLE u DROP COLUMN a: view v uses a">>(),
)
expectType<GetApplyError<typeof _vFirst, `alter table u rename column a to z`>>(
	toBe<DbtyperError<3916, "ALTER TABLE u RENAME COLUMN a: view v joins USING (a), which needs a in both tables">>(),
)
const _sFirst = sqlMigrations({ driver: sqliteMockDriver }).apply(
	`create table u (a text, n integer); create table x (a text, q integer); create view s as select u.n from u join x using (a); create view v as select n from u where a is null;`,
)
expectType<GetApplyError<typeof _sFirst, `alter table u drop column a`>>(
	toBe<DbtyperError<3913, "ALTER TABLE u DROP COLUMN a: view s uses a">>(),
)
expectType<GetApplyError<typeof _sFirst, `alter table u rename column a to z`>>(
	toBe<DbtyperError<3916, "ALTER TABLE u RENAME COLUMN a: view s joins USING (a), which needs a in both tables">>(),
)
