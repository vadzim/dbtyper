// SQLT-84 (#437): a SQLite CREATE VIEW without a column list may repeat an output name, as written or through `*`;
// SQLite names the repeats `<name>:1` … and each keeps its own type. A plain SELECT, a query nested in the view and a
// PostgreSQL view keep CORE-11 (3410). The implementer's own cases; the Check line is the test agent's. Checked
// against node:sqlite: `pragma table_info` gives the same names and types.
import { sqlMigrations, type CheckedSql, type GetQueryError } from "../../src/index.ts"
import type { DbtyperError } from "../../src/dbtyper-error.ts"
import { mockDriver, sqliteMockDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

type Code<E> = E extends DbtyperError<infer C, string> ? C : E
type CodeOf<T> = T extends `error [dbtyper:${infer C extends number}]: ${string}` ? C : "ok"
type T = string | null

const db = sqlMigrations({ driver: sqliteMockDriver })
	.apply(
		`create table t (id integer primary key, a text, b integer not null);
		 create view v as select a || 1, a || 1 from t;
		 create view w as select a, b as a, id as A from t;
		 create view s as select *, * from t;
		 create view k as with c as (select a from t) select c.a, c.a, b as a from c, t;
		 create view u as select a, id as a from t union select a, b from t;
		 create view l (x, y) as select a, b from t;`,
	)
	.database()

// SQLT-84: written repeats and `*` repeats get `:n` (case-insensitively), each with its own type
const _v = await db.query(`select * from v`)
expectType<typeof _v>(toBe<{ "a || 1": T; "a || 1:1": T }[]>())
const _w = await db.query(`select * from w`)
expectType<typeof _w>(toBe<{ a: T; "a:1": number; "A:2": number }[]>())
const _s = await db.query(`select * from s`)
expectType<typeof _s>(toBe<{ id: number; a: T; b: number; "id:1": number; "a:1": T; "b:1": number }[]>())
// SQLT-84: after a WITH, the main select list still names the view
const _k = await db.query(`select * from k`)
expectType<typeof _k>(toBe<{ a: T; "a:1": T; "a:2": number }[]>())
// SQLT-84: a set operation's names are its first arm's
const _u = await db.query(`select * from u`)
expectType<typeof _u>(toBe<{ a: T; "a:1": number }[]>())

// CORE-11: a plain SELECT keeps 3410, and so does a query nested in the view (a subquery, a CTE)
expectType<Code<GetQueryError<typeof db, `select a || 1, a || 1 from t`>>>(toBe<3410>())
expectType<CodeOf<CheckedSql<typeof db, `create view x as select * from (select a, a from t) q`>>>(toBe<3410>())
expectType<CodeOf<CheckedSql<typeof db, `create view x as with c as (select a, a from t) select * from c`>>>(
	toBe<3410>(),
)
expectType<CodeOf<CheckedSql<typeof db, `create view x as select a, (select a, a from t) from t`>>>(toBe<3410>())
// CORE-11: a PostgreSQL view keeps 3410
const _pg = sqlMigrations({ driver: mockDriver }).apply(`create table t (a text);`).database()
expectType<CodeOf<CheckedSql<typeof _pg, `create view x as select a, a from t`>>>(toBe<3410>())
