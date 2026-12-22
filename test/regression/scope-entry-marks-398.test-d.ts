// Regression (#398): a scope entry rebuilt by a join or by a subquery level keeps its marks and its columns' marks:
// the merged USING column of an FTS5 column (SQLT-59), a subquery's output spellings (SQLT-67), the optional side of
// an outer join for a whole-row reference (JSON-6); and a pseudo-column is no USING / NATURAL JOIN column (SQLT-15).
import { sqlMigrations, type GetQueryError } from "../../src/core/sql-database.ts"
import type { DbtyperError } from "../../src/dbtyper-error.ts"
import { mockDriver, sqliteMockDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

type Code<E> = E extends DbtyperError<infer C, string> ? C : E

const lite = sqlMigrations({ driver: sqliteMockDriver })
	.apply(
		`create table t (id integer primary key, v text); create table u (id integer primary key, w text);
		create table z (k text);
		create virtual table d1 using fts5(body, x); create virtual table d2 using fts5(body, y);`,
	)
	.database()

// SQLT-59, CORE-9: the merged column of an inner or left USING / NATURAL JOIN is the left FTS5 column: MATCH reads it
const _u1 = await lite.query(`select x from d1 join d2 using (body) where body match 'a'`)
expectType<typeof _u1>(toBe<Array<{ x: string | null }>>())
const _u2 = await lite.query(`select x from d1 left join d2 using (body) where body match 'a'`)
expectType<typeof _u2>(toBe<Array<{ x: string | null }>>())
const _u3 = await lite.query(`select x from d1 natural join d2 where body match 'a'`)
expectType<typeof _u3>(toBe<Array<{ x: string | null }>>())
const _u4 = await lite.query(`select x from d1 join d2 using (body) left join t on 1 where body match 'a'`)
expectType<typeof _u4>(toBe<Array<{ x: string | null }>>())
// SQLT-59: of a FULL join it is a coalesce of both copies, no FTS5 column (SQLite rejects the MATCH)
expectType<Code<GetQueryError<typeof lite, `select x from d1 full join d2 using (body) where body match 'a'`>>>(
	toBe<1923>(),
)

// SQLT-15, CORE-9: `rowid` is no column of the table to USING (3411, as SQLite) nor merged by NATURAL JOIN
expectType<Code<GetQueryError<typeof lite, `select t.v from t join u using (rowid)`>>>(toBe<3411>())
expectType<Code<GetQueryError<typeof lite, `select z.k from z join z as z2 using (rowid)`>>>(toBe<3411>())
expectType<Code<GetQueryError<typeof lite, `select rowid as b from t natural join u`>>>(toBe<3404>())
const _n1 = await lite.query(`select z2.rowid as a from z natural join z as z2`)
expectType<typeof _n1>(toBe<Array<{ a: number }>>())

// SQLT-67: a subquery's output spelling survives an outer join and a USING join
const _s1 = await lite.query(`select s.* from t left join (select v as "Big" from t) s on 1`)
expectType<typeof _s1>(toBe<Array<{ Big: string | null }>>())
const _s2 = await lite.query(`select s.* from (select v as "Big", id from t) s join u using (id)`)
expectType<typeof _s2>(toBe<Array<{ Big: string | null; id: number }>>())

const pg = sqlMigrations({ driver: mockDriver })
	.apply(
		`create table a (id integer primary key, n text not null); create table b (id integer primary key, m text not null);
		create table c (id integer primary key);`,
	)
	.database()

// JSON-6: the whole row of the optional side is `| null` with its declared columns, after a later join, a USING
// join, a second outer join, and read from a subquery
type BRow = { r: { id: number; m: string } | null }
const _j1 = await pg.query(`select row_to_json(b) as r from a left join b on b.id = a.id join c using (id)`)
expectType<typeof _j1>(toBe<BRow[]>())
const _j2 = await pg.query(`select (select row_to_json(b)) as r from a left join b on b.id = a.id`)
expectType<typeof _j2>(toBe<BRow[]>())
const _j3 = await pg.query(`select row_to_json(b) as r from a left join b on true full join c on true`)
expectType<typeof _j3>(toBe<BRow[]>())
const _j4 = await pg.query(`select row_to_json(b) as r from a left join b using (id)`)
expectType<typeof _j4>(toBe<Array<{ r: { m: string } | null }>>())
