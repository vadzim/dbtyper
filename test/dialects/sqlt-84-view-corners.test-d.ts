// SQLT-84 corners (#408): a SQLite view names its columns again after RENAME / ADD / DROP COLUMN as SQLite does: a
// name taken twice gets `:1`, an expression named by its text is rewritten, and set operations, CTEs and subqueries
// pass on what their columns follow. The real-engine side, with the same chains: test/runtime/sqlt-84-view-corners.test.ts.
import { sqlMigrations } from "../../src/core/sql-database.ts"
import { sqliteMockDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

type T = string | null

const chain = sqlMigrations({ driver: sqliteMockDriver })
	.apply(
		`create table t (id integer primary key, a text, c text);
		 create view k as select a, c as k from t;
		 create view s as select *, a as nm from t;
		 create view e as select upper(a), length(a)+1, a  ||  'x', upper(t.a), "a" || 'a', count(a) from t;
		 create view u as select a from t union select c from t;
		 create view us as select * from t union select * from t;
		 create view cs as with q as (select * from t) select * from q;
		 create view ss as select * from (select * from t) as x;
		 create view se as select * from (select upper(a) from t) as x;`,
	)
	.apply(`alter table t rename column a to k`)
	.apply(`alter table t add column nm text`)
const db = chain.database()

// SQLT-84: the renamed column takes `k`, so the alias `k` after it becomes `k:1`
const _k = await db.query(`select * from k`)
expectType<typeof _k>(toBe<{ k: T; "k:1": T }[]>())
// SQLT-84: the column ADD COLUMN gives through `*` comes first, so the alias `nm` becomes `nm:1`
const _s = await db.query(`select * from s`)
expectType<typeof _s>(toBe<{ id: number; k: T; c: T; nm: T; "nm:1": T }[]>())
// SQLT-84: expression names are rewritten as SQLite rewrites the view's text (spaces and quotes kept, `count` too)
const _e = await db.query(`select * from e`)
expectType<typeof _e>(
	toBe<
		{
			"upper(k)": T
			"length(k)+1": number | null
			"k  ||  'x'": T
			"upper(t.k)": T
			"\"k\" || 'a'": T
			"count(k)": number
		}[]
	>(),
)
// SQLT-84: a set operation's names are its first arm's; `*` in every arm gains the added column
const _u = await db.query(`select * from u`)
expectType<typeof _u>(toBe<{ k: T }[]>())
const _us = await db.query(`select * from us`)
expectType<typeof _us>(toBe<{ id: number; k: T; c: T; nm: T }[]>())
// SQLT-84: `*` over a CTE or a subquery follows what their columns follow
const _cs = await db.query(`select * from cs`)
expectType<typeof _cs>(toBe<{ id: number; k: T; c: T; nm: T }[]>())
const _ss = await db.query(`select * from ss`)
expectType<typeof _ss>(toBe<{ id: number; k: T; c: T; nm: T }[]>())
const _se = await db.query(`select * from se`)
expectType<typeof _se>(toBe<{ "upper(k)": T }[]>())

// SQLT-84: renamed back, every column has its own name again; RENAME TO quotes the new table name in expressions;
// a DROP COLUMN takes the `:1` away
const back = chain
	.apply(`alter table t rename column k to a`)
	.apply(`alter table t rename to t2`)
	.apply(`alter table t2 drop column nm`)
	.database()
const _bk = await back.query(`select * from k`)
expectType<typeof _bk>(toBe<{ a: T; k: T }[]>())
const _bs = await back.query(`select * from s`)
expectType<typeof _bs>(toBe<{ id: number; a: T; c: T; nm: T }[]>())
const _be = await back.query(`select * from e`)
expectType<typeof _be>(
	toBe<
		{
			"upper(a)": T
			"length(a)+1": number | null
			"a  ||  'x'": T
			'upper("t2".a)': T
			"\"a\" || 'a'": T
			"count(a)": number
		}[]
	>(),
)

// SQLT-84: a quoted new name is written quoted in an expression; with two tables of the column only the renamed
// table's references change (by its name or its alias)
const quoted = sqlMigrations({ driver: sqliteMockDriver })
	.apply(
		`create table t (id integer primary key, a text);
		 create table w (id integer primary key, a text);
		 create view q as select upper(a), a from t;
		 create view j as select y.a || w.a, upper(x.a) from t y join w on y.id = w.id join t x on x.id = y.id;`,
	)
	.apply(`alter table t rename column a to "Bb"`)
	.database()
const _q = await quoted.query(`select * from q`)
expectType<typeof _q>(toBe<{ 'upper("Bb")': T; Bb: T }[]>())
const _j = await quoted.query(`select * from j`)
expectType<typeof _j>(toBe<{ 'y."Bb" || w.a': T; 'upper(x."Bb")': T }[]>())

// SQLT-84: RENAME TO shows the new table name as written; a comment in an expression keeps its text
const spelled = sqlMigrations({ driver: sqliteMockDriver })
	.apply(
		`create table t (id integer primary key, a text); create view v as select upper(t.a), upper(a /* a */) from t;`,
	)
	.apply(`alter table t rename column a to b`)
	.apply(`alter table t rename to Tt`)
	.database()
const _sp = await spelled.query(`select * from v`)
expectType<typeof _sp>(toBe<{ 'upper("Tt".b)': T; "upper(b /* a */)": T }[]>())
