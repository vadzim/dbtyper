// SQLT-84, SQLT-86 (#432, by the implementer): two cases the one walk over a SQLite view fixed, each checked on
// node:sqlite (SQLite 3.54): a column SQLite left out of a view comes back after another source of the view was
// dropped and created again, and a USING column that several left FROM items have.
import { sqlMigrations, type GetApplyError } from "../../src/core/sql-database.ts"
import type { DbtyperError } from "../../src/dbtyper-error.ts"
import { sqliteMockDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

type T = string | null
type N = number | null
const m = sqlMigrations({ driver: sqliteMockDriver })

// SQLT-84: the sixth `abc` (of t) is left out; DROP and CREATE TABLE of another source (u) keeps it, and a DROP COLUMN
// that frees a name brings it back
const six = `create table t2 (abC text, y text); create table t3 (aBc text); create table t4 (aBC text);
	create table t5 (Abc text); create table u (abc text); create table t (ABC text, x integer);
	create view v as select t2.*, t3.*, t4.*, t5.*, u.*, t.* from t2, t3, t4, t5, u, t;`
const _back = await m
	.apply(`${six} drop table u; create table u (abc text, k text); alter table t2 drop column abC;`)
	.database()
	.query(`select * from v`)
expectType<typeof _back>(toBe<{ y: T; aBc: T; "aBC:1": T; "Abc:2": T; "abc:3": T; k: T; "ABC:4": T; x: N }[]>())

// SQLT-86: `from u, w join x using (a)`: SQLite binds `a` to the leftmost of u and w that has it at each read, so a
// RENAME or DROP COLUMN of it fails only once neither has it
type Two = `create table u (a text, n integer); create table w (a text, m integer); create table x (a text, p integer);
	create view v as select n from u, w join x using (a);`
type Using<Tb extends string> =
	`ALTER TABLE ${Tb} RENAME COLUMN a: view v joins USING (a), which needs a in both tables`
expectType<GetApplyError<typeof m, `${Two} alter table u rename column a to z;`>>(toBe<null>())
expectType<GetApplyError<typeof m, `${Two} alter table u rename column a to z; alter table w rename column a to z;`>>(
	toBe<DbtyperError<3916, Using<"w">>>(),
)
expectType<GetApplyError<typeof m, `${Two} alter table u drop column a; alter table w drop column a;`>>(
	toBe<DbtyperError<3913, "ALTER TABLE w DROP COLUMN a: view v uses a">>(),
)
// SQLT-86: a column that comes back under its name binds again
expectType<
	GetApplyError<
		typeof m,
		`${Two} alter table u rename column a to z; alter table u rename column z to a; alter table w drop column a;`
	>
>(toBe<null>())
// SQLT-86: through RENAME TO of either table
expectType<
	GetApplyError<
		typeof m,
		`${Two} alter table w rename to w2; alter table u drop column a; alter table w2 rename column a to z;`
	>
>(toBe<DbtyperError<3916, Using<"w2">>>())
expectType<
	GetApplyError<
		typeof m,
		`${Two} alter table u rename to u2; alter table w drop column a; alter table u2 drop column a;`
	>
>(toBe<DbtyperError<3913, "ALTER TABLE u2 DROP COLUMN a: view v uses a">>())
