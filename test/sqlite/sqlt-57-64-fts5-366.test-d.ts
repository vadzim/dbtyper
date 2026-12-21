// SQLT-57…SQLT-64 (#366): FTS5 virtual tables in SQLite chains.
import { sqlMigrations, type GetApplyError, type GetQueryError } from "../../src/core/sql-database.ts"
import type { DbtyperError } from "../../src/dbtyper-error.ts"
import { sqliteBigintDriver, sqliteDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

const migrations = sqlMigrations({ driver: sqliteDriver })
const bigMigrations = sqlMigrations({ driver: sqliteBigintDriver })

/** The error code of a dbtyper error type, for Checks that name a code but not the full message. */
type CodeOf<E> = E extends { __sql_parser_error_code__: infer C } ? C : never

const usersDdl = `create table users (id integer primary key, name text not null, email text, score real, avatar blob);`
const docsDdl = `create virtual table docs using fts5(title, body, tag unindexed, tokenize = 'porter unicode61', prefix = '2 3', content = '', content_rowid = 'id');`
const ddl = `${usersDdl}\n${docsDdl}` as const
const db = migrations.apply(ddl).database()
const bigDb = bigMigrations.apply(ddl).database()

// Check SQLT-57: the full CREATE is applied, `docs` has exactly the columns title, body, tag (options are not columns)
const _cols = await db.query(`select title, body, tag from docs`)
expectType<typeof _cols>(toBe<Array<{ title: string | null; body: string | null; tag: string | null }>>())
const _all = await db.query(`select * from docs`)
expectType<typeof _all>(toBe<Array<{ title: string | null; body: string | null; tag: string | null }>>())
// @ts-expect-error content, tokenize and the other options are not columns
db.query(`select tokenize from docs`)

// Check SQLT-57: a typed column, or a column named rank, is dbtyper:1921; an unknown option is dbtyper:1922
const typedCol = `create virtual table docs using fts5(title text)` as const
// @ts-expect-error
migrations.apply(typedCol)
expectType<CodeOf<GetApplyError<typeof migrations, typeof typedCol>>>(toBe<1921>())
const rankCol = `create virtual table docs using fts5(rank)` as const
// @ts-expect-error
migrations.apply(rankCol)
expectType<CodeOf<GetApplyError<typeof migrations, typeof rankCol>>>(toBe<1921>())
const colourOpt = `create virtual table docs using fts5(title, colour = 'red')` as const
// @ts-expect-error
migrations.apply(colourOpt)
expectType<GetApplyError<typeof migrations, typeof colourOpt>>(toBe<DbtyperError<1922, "Unknown FTS5 option colour">>())

// Check SQLT-57: IF NOT EXISTS, module name case-insensitive; a second CREATE changes nothing
const again = migrations
	.apply(`create virtual table docs using fts5(title, body, tag unindexed);`)
	.apply(`create virtual table if not exists docs using FTS5(title);`)
	.database()
const _again = await again.query(`select * from docs`)
expectType<typeof _again>(toBe<Array<{ title: string | null; body: string | null; tag: string | null }>>())

// Check SQLT-58: `select *` and rowid / rank
const _star = await db.query(`select * from docs`)
expectType<typeof _star>(toBe<Array<{ title: string | null; body: string | null; tag: string | null }>>())
const _rr = await db.query(`select rowid, rank, title from docs`)
expectType<typeof _rr>(toBe<Array<{ rowid: number; rank: number | null; title: string | null }>>())

// Check SQLT-58: with the bigint driver rowid is bigint, rank stays number | null
const _big = await bigDb.query(`select rowid, rank, title from docs`)
expectType<typeof _big>(toBe<Array<{ rowid: bigint; rank: number | null; title: string | null }>>())

// Check SQLT-59: MATCH on the table-name column, parameters typed string
const _m1 = await db.query(`select title from docs where docs match ?`, ["a"])
expectType<typeof _m1>(toBe<Array<{ title: string | null }>>())
// @ts-expect-error params are [string]
db.query(`select title from docs where docs match ?`, [1])
const _m2 = await db.query(`select d.title from docs d where d.docs match :q`, { q: "a" })
expectType<typeof _m2>(toBe<Array<{ title: string | null }>>())
// @ts-expect-error params are { q: string }
db.query(`select d.title from docs d where d.docs match :q`, { q: 1 })
// a declared column on the left is ok
const _m3 = await db.query(`select title from docs where title match 'a'`)
expectType<typeof _m3>(toBe<Array<{ title: string | null }>>())

// Check SQLT-59: MATCH on an ordinary column, or in the select list, is dbtyper:1923
const mUsers = `select name from users where name match 'a'` as const
// @ts-expect-error
db.query(mUsers)
expectType<GetQueryError<typeof db, typeof mUsers>>(
	toBe<DbtyperError<1923, "MATCH needs an FTS5 table or one of its columns on the left, in WHERE or ON">>(),
)
const mSelect = `select docs match 'a' as m from docs` as const
// @ts-expect-error
db.query(mSelect)
expectType<GetQueryError<typeof db, typeof mSelect>>(
	toBe<DbtyperError<1923, "MATCH needs an FTS5 table or one of its columns on the left, in WHERE or ON">>(),
)

// Check SQLT-60: the table-name column anywhere but MATCH / auxiliary functions / INSERT column list is dbtyper:1926
const nameSel = `select docs from docs` as const
// @ts-expect-error
db.query(nameSel)
expectType<CodeOf<GetQueryError<typeof db, typeof nameSel>>>(toBe<1926>())
const nameEq = `select title from docs where docs = 'a'` as const
// @ts-expect-error
db.query(nameEq)
expectType<CodeOf<GetQueryError<typeof db, typeof nameEq>>>(toBe<1926>())

// Check SQLT-61: auxiliary functions
const _aux = await db.query(
	`select bm25(docs) as s, bm25(docs, 10.0, 1.0) as w, highlight(docs, 0, '<b>', '</b>') as h, snippet(docs, 1, '<b>', '</b>', '…', 8) as n from docs where docs match 'a' order by rank`,
)
expectType<typeof _aux>(toBe<Array<{ s: number; w: number; h: string | null; n: string | null }>>())

// Check SQLT-61: bm25 on an ordinary table is dbtyper:1924; a wrong argument count is dbtyper:1925
const bmUsers = `select bm25(users) from users` as const
// @ts-expect-error
db.query(bmUsers)
expectType<GetQueryError<typeof db, typeof bmUsers>>(
	toBe<DbtyperError<1924, "bm25 needs an FTS5 table of the FROM clause as its first argument">>(),
)
const hlArgs = `select highlight(docs, 0) from docs` as const
// @ts-expect-error
db.query(hlArgs)
expectType<CodeOf<GetQueryError<typeof db, typeof hlArgs>>>(toBe<1925>())

// Check SQLT-62: INSERT into an FTS5 table
const _ins = await db.query(`insert into docs (rowid, title) values (7, 'a') returning rowid, title`)
expectType<typeof _ins>(toBe<Array<{ rowid: number; title: string | null }>>())
const numForTitle = `insert into docs (title) values (42)` as const
// @ts-expect-error
db.query(numForTitle)
expectType<CodeOf<GetQueryError<typeof db, typeof numForTitle>>>(toBe<2510>())

// Check SQLT-62: special commands, UPDATE and DELETE with MATCH are ok
await db.query(`insert into docs(docs) values ('rebuild')`)
await db.query(`insert into docs(docs, rank) values ('rank', 'bm25(10.0)')`)
await db.query(`update docs set body = 'b' where rowid = 7`)
await db.query(`delete from docs where docs match 'a'`)

// Check SQLT-63: shadow tables are not part of the typed schema
const shadow = `select * from docs_data` as const
// @ts-expect-error
db.query(shadow)
expectType<CodeOf<GetQueryError<typeof db, typeof shadow>>>(toBe<2200>())

// Check SQLT-64: DROP TABLE removes the FTS5 table
const dropped = migrations.apply(`${docsDdl} drop table docs;`).database()
// @ts-expect-error
dropped.query(`select * from docs`)
const _afterDrop = `select * from docs` as const
expectType<CodeOf<GetQueryError<typeof dropped, typeof _afterDrop>>>(toBe<2200>())

// Check SQLT-64: ALTER TABLE of an FTS5 table (add column, rename) is dbtyper:1916
const alterAdd = `${docsDdl} alter table docs add column x;` as const
// @ts-expect-error
migrations.apply(alterAdd)
expectType<GetApplyError<typeof migrations, typeof alterAdd>>(
	toBe<DbtyperError<1916, "ALTER TABLE on an FTS5 table is not supported in migrations">>(),
)
const alterRename = `${docsDdl} alter table docs rename to d2;` as const
// @ts-expect-error
migrations.apply(alterRename)
expectType<GetApplyError<typeof migrations, typeof alterRename>>(
	toBe<DbtyperError<1916, "ALTER TABLE on an FTS5 table is not supported in migrations">>(),
)

// Check SQLT-64: other virtual table modules stay unsupported
const rtree = `create virtual table r using rtree(id, x0, x1)` as const
// @ts-expect-error
migrations.apply(rtree)
expectType<GetApplyError<typeof migrations, typeof rtree>>(
	toBe<DbtyperError<1916, "CREATE VIRTUAL TABLE is not supported in migrations">>(),
)
const fts4 = `create virtual table f using fts4(a)` as const
// @ts-expect-error
migrations.apply(fts4)
expectType<GetApplyError<typeof migrations, typeof fts4>>(
	toBe<DbtyperError<1916, "CREATE VIRTUAL TABLE is not supported in migrations">>(),
)
