// SQLT-59, SQLT-61 (#366, review): MATCH and the auxiliary functions on the optional side of an outer join, and the
// parameter types of the auxiliary functions' arguments.
import { sqlMigrations } from "../../src/core/sql-database.ts"
import { sqliteDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

const db = sqlMigrations({ driver: sqliteDriver })
	.apply(
		`create table users (id integer primary key, name text);
		create virtual table docs using fts5(Title, body);`,
	)
	.database()

// SQLT-59: an outer join keeps the FTS5 table: MATCH in ON and in WHERE, rowid nullable
const _j1 = await db.query(`select u.name, d.rowid from users u left join docs d on d.docs match u.name`)
expectType<typeof _j1>(toBe<Array<{ name: string | null; rowid: number | null }>>())
// SQLT-61: bm25 of the optional side; SQLT-58: `d.*` stays the declared columns, in their spelling (SQLT-67)
const _j2 = await db.query(`select bm25(d.docs) as s from users u left join docs d on 1 where d.docs match 'a'`)
expectType<typeof _j2>(toBe<Array<{ s: number }>>())
const _j3 = await db.query(`select d.* from users u left join docs d on 1`)
expectType<typeof _j3>(toBe<Array<{ Title: string | null; body: string | null }>>())
// SQLT-58: a subquery that selects rowid and rank has them in its `*`
const _s = await db.query(`select * from (select rowid, rank, title from docs where docs match 'a') s`)
expectType<typeof _s>(toBe<Array<{ rowid: number; rank: number | null; Title: string | null }>>())

// SQLT-61: parameters as weights and as highlight arguments; SQLT-59: MATCH inside parentheses
const _w = await db.query(
	`select bm25(docs, ?, ?) as s, highlight(docs, ?, ?, ?) as h from docs where (docs match ?)`,
	[1, 2, 0, "<b>", "</b>", "q"],
)
expectType<typeof _w>(toBe<Array<{ s: number; h: string | null }>>())
// @ts-expect-error the highlight column index is a number
db.query(`select highlight(docs, ?, '<b>', '</b>') as h from docs where docs match 'a'`, ["x"])
