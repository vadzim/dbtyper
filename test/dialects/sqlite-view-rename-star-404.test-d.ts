// #404: SQLite rewrites a view's SQL on RENAME COLUMN and expands its `*` again at each prepare, so its result
// follows later ALTERs of its tables (probed on node:sqlite 3.54); a PostgreSQL view keeps the names and columns it
// had at CREATE VIEW. SPEC-Q (#404, A): DROP COLUMN takes the column out of a `*` view as well.
import { sqlMigrations } from "../../src/core/sql-database.ts"
import { mockDriver, sqliteMockDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

const ddl = `create table users (id integer primary key, name text not null, age int);
	create table orders (id integer primary key, user_id int, qty int);
	create view v_cols as select id, name from users;
	create view v_star as select * from users;
	create view v_qual as select u.name from users u;
	create view v_tab as select users.name from users;
	create view v_alias as select name as name, age as years from users;
	create view v_tstar as select u.*, o.qty from users u join orders o on o.user_id = u.id;
	create view v_left as select o.qty, u.* from orders o left join users u on u.id = o.user_id;
	create view v_list (a, b) as select id, name from users;
	create view v_over as select * from v_star;
	create view v_over_cols as select * from v_cols;`

const lite = sqlMigrations({ driver: sqliteMockDriver })
	.apply(ddl)
	.apply(`alter table users rename column name to nm;`)
	.apply(`alter table users add column flag integer not null default 0;`)
	.database()

const _cols = await lite.query(`select * from v_cols`)
expectType<typeof _cols>(toBe<Array<{ id: number; nm: string }>>())
const _star = await lite.query(`select * from v_star`)
expectType<typeof _star>(toBe<Array<{ id: number; nm: string; age: number | null; flag: number }>>())
const _qual = await lite.query(`select * from v_qual`)
expectType<typeof _qual>(toBe<Array<{ nm: string }>>())
const _tab = await lite.query(`select * from v_tab`)
expectType<typeof _tab>(toBe<Array<{ nm: string }>>())
// an alias is the view's own name: SQLite rewrites `name as name` to `nm as name`
const _alias = await lite.query(`select * from v_alias`)
expectType<typeof _alias>(toBe<Array<{ name: string; years: number | null }>>())
const _tstar = await lite.query(`select * from v_tstar`)
expectType<typeof _tstar>(
	toBe<Array<{ id: number; nm: string; age: number | null; flag: number; qty: number | null }>>(),
)
// the optional side of a LEFT JOIN: the new NOT NULL column is nullable there
const _left = await lite.query(`select * from v_left`)
expectType<typeof _left>(
	toBe<
		Array<{ qty: number | null; id: number | null; nm: string | null; age: number | null; flag: number | null }>
	>(),
)
const _list = await lite.query(`select * from v_list`)
expectType<typeof _list>(toBe<Array<{ a: number; b: string }>>())
// a view's `*` over a view expands that view again
const _over = await lite.query(`select * from v_over`)
expectType<typeof _over>(toBe<Array<{ id: number; nm: string; age: number | null; flag: number }>>())
const _overCols = await lite.query(`select * from v_over_cols`)
expectType<typeof _overCols>(toBe<Array<{ id: number; nm: string }>>())
// the old name is gone
// @ts-expect-error dbtyper:2300 unknown column
await lite.query(`select name from v_cols`)

// after RENAME TABLE the views still follow the table; DROP COLUMN takes the column out of a `*` view
const ddl2 = `create table users (id integer primary key, name text not null, age int);
	create view v_cols as select id, name from users;
	create view v_star as select * from users;
	create view v_over as select * from v_star;`
const lite2 = sqlMigrations({ driver: sqliteMockDriver })
	.apply(ddl2)
	.apply(`alter table users rename to people;`)
	.apply(`alter table people rename column name to nm;`)
	.apply(`alter table people add column email text;`)
	.apply(`alter table people drop column age;`)
	.database()
const _star2 = await lite2.query(`select * from v_star`)
expectType<typeof _star2>(toBe<Array<{ id: number; nm: string; email: string | null }>>())
const _cols2 = await lite2.query(`select * from v_cols`)
expectType<typeof _cols2>(toBe<Array<{ id: number; nm: string }>>())
const _over2 = await lite2.query(`select * from v_over`)
expectType<typeof _over2>(toBe<Array<{ id: number; nm: string; email: string | null }>>())

// SQLite folds names and keeps the new spelling as written in the ALTER
const spelled = sqlMigrations({ driver: sqliteMockDriver })
	.apply(
		`create table t (id integer primary key, Name text);
		 create view v as select NAME from t;`,
	)
	.apply(`alter table t rename column name to NewNm;`)
	.database()
const _spelled = await spelled.query(`select * from v`)
expectType<typeof _spelled>(toBe<Array<{ NewNm: string | null }>>())

// PostgreSQL: a view keeps its output names and its column set
const pg = sqlMigrations({ driver: mockDriver })
	.apply(
		`create table users (id integer primary key, name text not null);
		 create view v_cols as select id, name from users;
		 create view v_star as select * from users;`,
	)
	.apply(`alter table users rename column name to nm;`)
	.apply(`alter table users add column age integer;`)
	.database()
const _pgCols = await pg.query(`select * from v_cols`)
expectType<typeof _pgCols>(toBe<Array<{ id: number; name: string }>>())
const _pgStar = await pg.query(`select * from v_star`)
expectType<typeof _pgStar>(toBe<Array<{ id: number; name: string }>>())
