// Check LIM-4 (verification/limits.md, spec e89af0a): a query whose innermost (8th) level selects a column of the outermost
// level → typed; the same at each depth 1…8; an EXISTS chain 8 deep → typed; a scalar subquery in the select list typed at
// depth 1…4. Level 1 is the outermost query. Skipped until #446 is implemented.
import { sqlMigrations } from "../../src/core/sql-database.ts"
import { mockDriver, sqliteDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

const pg = sqlMigrations({ driver: mockDriver }).apply(`create table t (a integer not null primary key);`).database()

// Check LIM-4 (pg): WHERE IN chain, depth 1; the innermost level selects the outermost column o.a
const _pgIn1 = await pg.query(`select o.a from t o`)
expectType<typeof _pgIn1>(toBe<{ a: number }[]>())

// Check LIM-4 (pg): WHERE IN chain, depth 2; the innermost level selects the outermost column o.a
const _pgIn2 = await pg.query(`select o.a from t o where o.a in (select o.a from t l2)`)
expectType<typeof _pgIn2>(toBe<{ a: number }[]>())

// Check LIM-4 (pg): WHERE IN chain, depth 3; the innermost level selects the outermost column o.a
const _pgIn3 = await pg.query(
	`select o.a from t o where o.a in (select l2.a from t l2 where l2.a in (select o.a from t l3))`,
)
expectType<typeof _pgIn3>(toBe<{ a: number }[]>())

// Check LIM-4 (pg): WHERE IN chain, depth 4; the innermost level selects the outermost column o.a
const _pgIn4 = await pg.query(
	`select o.a from t o where o.a in (select l2.a from t l2 where l2.a in (select l3.a from t l3 where l3.a in (select o.a from t l4)))`,
)
expectType<typeof _pgIn4>(toBe<{ a: number }[]>())

// Check LIM-4 (pg): WHERE IN chain, depth 5; the innermost level selects the outermost column o.a
const _pgIn5 = await pg.query(
	`select o.a from t o where o.a in (select l2.a from t l2 where l2.a in (select l3.a from t l3 where l3.a in (select l4.a from t l4 where l4.a in (select o.a from t l5))))`,
)
expectType<typeof _pgIn5>(toBe<{ a: number }[]>())

// Check LIM-4 (pg): WHERE IN chain, depth 6; the innermost level selects the outermost column o.a
const _pgIn6 = await pg.query(
	`select o.a from t o where o.a in (select l2.a from t l2 where l2.a in (select l3.a from t l3 where l3.a in (select l4.a from t l4 where l4.a in (select l5.a from t l5 where l5.a in (select o.a from t l6)))))`,
)
expectType<typeof _pgIn6>(toBe<{ a: number }[]>())

// Check LIM-4 (pg): WHERE IN chain, depth 7; the innermost level selects the outermost column o.a
const _pgIn7 = await pg.query(
	`select o.a from t o where o.a in (select l2.a from t l2 where l2.a in (select l3.a from t l3 where l3.a in (select l4.a from t l4 where l4.a in (select l5.a from t l5 where l5.a in (select l6.a from t l6 where l6.a in (select o.a from t l7))))))`,
)
expectType<typeof _pgIn7>(toBe<{ a: number }[]>())

// Check LIM-4 (pg): WHERE IN chain, depth 8; the innermost level selects the outermost column o.a
const _pgIn8 = await pg.query(
	`select o.a from t o where o.a in (select l2.a from t l2 where l2.a in (select l3.a from t l3 where l3.a in (select l4.a from t l4 where l4.a in (select l5.a from t l5 where l5.a in (select l6.a from t l6 where l6.a in (select l7.a from t l7 where l7.a in (select o.a from t l8)))))))`,
)
expectType<typeof _pgIn8>(toBe<{ a: number }[]>())

// Check LIM-4 (pg): EXISTS chain 8 deep, correlated to the outermost level
const _pgExists8 = await pg.query(
	`select o.a from t o where exists (select 1 as x from t l2 where l2.a = o.a and exists (select 1 as x from t l3 where l3.a = o.a and exists (select 1 as x from t l4 where l4.a = o.a and exists (select 1 as x from t l5 where l5.a = o.a and exists (select 1 as x from t l6 where l6.a = o.a and exists (select 1 as x from t l7 where l7.a = o.a and exists (select 1 as x from t l8 where l8.a = o.a)))))))`,
)
expectType<typeof _pgExists8>(toBe<{ a: number }[]>())

// Check LIM-4 (pg): subqueries in FROM, depth 1
const _pgFrom1 = await pg.query(`select a from t`)
expectType<typeof _pgFrom1>(toBe<{ a: number }[]>())

// Check LIM-4 (pg): CTEs, each inside the previous one, depth 1
const _pgCte1 = await pg.query(`select a from t`)
expectType<typeof _pgCte1>(toBe<{ a: number }[]>())

// Check LIM-4 (pg): subqueries in FROM, depth 2
const _pgFrom2 = await pg.query(`select a from (select a from t) as s1`)
expectType<typeof _pgFrom2>(toBe<{ a: number }[]>())

// Check LIM-4 (pg): CTEs, each inside the previous one, depth 2
const _pgCte2 = await pg.query(`with c1 as (select a from t) select a from c1`)
expectType<typeof _pgCte2>(toBe<{ a: number }[]>())

// Check LIM-4 (pg): subqueries in FROM, depth 3
const _pgFrom3 = await pg.query(`select a from (select a from (select a from t) as s2) as s1`)
expectType<typeof _pgFrom3>(toBe<{ a: number }[]>())

// Check LIM-4 (pg): CTEs, each inside the previous one, depth 3
const _pgCte3 = await pg.query(`with c1 as (with c2 as (select a from t) select a from c2) select a from c1`)
expectType<typeof _pgCte3>(toBe<{ a: number }[]>())

// Check LIM-4 (pg): subqueries in FROM, depth 4
const _pgFrom4 = await pg.query(`select a from (select a from (select a from (select a from t) as s3) as s2) as s1`)
expectType<typeof _pgFrom4>(toBe<{ a: number }[]>())

// Check LIM-4 (pg): CTEs, each inside the previous one, depth 4
const _pgCte4 = await pg.query(
	`with c1 as (with c2 as (with c3 as (select a from t) select a from c3) select a from c2) select a from c1`,
)
expectType<typeof _pgCte4>(toBe<{ a: number }[]>())

// Check LIM-4 (pg): subqueries in FROM, depth 5
const _pgFrom5 = await pg.query(
	`select a from (select a from (select a from (select a from (select a from t) as s4) as s3) as s2) as s1`,
)
expectType<typeof _pgFrom5>(toBe<{ a: number }[]>())

// Check LIM-4 (pg): CTEs, each inside the previous one, depth 5
const _pgCte5 = await pg.query(
	`with c1 as (with c2 as (with c3 as (with c4 as (select a from t) select a from c4) select a from c3) select a from c2) select a from c1`,
)
expectType<typeof _pgCte5>(toBe<{ a: number }[]>())

// Check LIM-4 (pg): subqueries in FROM, depth 6
const _pgFrom6 = await pg.query(
	`select a from (select a from (select a from (select a from (select a from (select a from t) as s5) as s4) as s3) as s2) as s1`,
)
expectType<typeof _pgFrom6>(toBe<{ a: number }[]>())

// Check LIM-4 (pg): CTEs, each inside the previous one, depth 6
const _pgCte6 = await pg.query(
	`with c1 as (with c2 as (with c3 as (with c4 as (with c5 as (select a from t) select a from c5) select a from c4) select a from c3) select a from c2) select a from c1`,
)
expectType<typeof _pgCte6>(toBe<{ a: number }[]>())

// Check LIM-4 (pg): subqueries in FROM, depth 7
const _pgFrom7 = await pg.query(
	`select a from (select a from (select a from (select a from (select a from (select a from (select a from t) as s6) as s5) as s4) as s3) as s2) as s1`,
)
expectType<typeof _pgFrom7>(toBe<{ a: number }[]>())

// Check LIM-4 (pg): CTEs, each inside the previous one, depth 7
const _pgCte7 = await pg.query(
	`with c1 as (with c2 as (with c3 as (with c4 as (with c5 as (with c6 as (select a from t) select a from c6) select a from c5) select a from c4) select a from c3) select a from c2) select a from c1`,
)
expectType<typeof _pgCte7>(toBe<{ a: number }[]>())

// Check LIM-4 (pg): subqueries in FROM, depth 8
const _pgFrom8 = await pg.query(
	`select a from (select a from (select a from (select a from (select a from (select a from (select a from (select a from t) as s7) as s6) as s5) as s4) as s3) as s2) as s1`,
)
expectType<typeof _pgFrom8>(toBe<{ a: number }[]>())

// Check LIM-4 (pg): CTEs, each inside the previous one, depth 8
const _pgCte8 = await pg.query(
	`with c1 as (with c2 as (with c3 as (with c4 as (with c5 as (with c6 as (with c7 as (select a from t) select a from c7) select a from c6) select a from c5) select a from c4) select a from c3) select a from c2) select a from c1`,
)
expectType<typeof _pgCte8>(toBe<{ a: number }[]>())

// Check LIM-4 (pg): scalar subqueries in the select list, 1 deep
const _pgScalar1 = await pg.query(`select (select max(a) from t) as x from t`)
expectType<typeof _pgScalar1>(toBe<{ x: number | null }[]>())

// Check LIM-4 (pg): scalar subqueries in the select list, 2 deep
const _pgScalar2 = await pg.query(`select (select (select max(a) from t) as x from t) as x from t`)
expectType<typeof _pgScalar2>(toBe<{ x: number | null }[]>())

// Check LIM-4 (pg): scalar subqueries in the select list, 3 deep
const _pgScalar3 = await pg.query(`select (select (select (select max(a) from t) as x from t) as x from t) as x from t`)
expectType<typeof _pgScalar3>(toBe<{ x: number | null }[]>())

// Check LIM-4 (pg): scalar subqueries in the select list, 4 deep
const _pgScalar4 = await pg.query(
	`select (select (select (select (select max(a) from t) as x from t) as x from t) as x from t) as x from t`,
)
expectType<typeof _pgScalar4>(toBe<{ x: number | null }[]>())

const sqlite = sqlMigrations({ driver: sqliteDriver })
	.apply(`create table t (a integer not null primary key);`)
	.database()

// Check LIM-4 (sqlite): WHERE IN chain, depth 1; the innermost level selects the outermost column o.a
const _sqliteIn1 = await sqlite.query(`select o.a from t o`)
expectType<typeof _sqliteIn1>(toBe<{ a: number }[]>())

// Check LIM-4 (sqlite): WHERE IN chain, depth 2; the innermost level selects the outermost column o.a
const _sqliteIn2 = await sqlite.query(`select o.a from t o where o.a in (select o.a from t l2)`)
expectType<typeof _sqliteIn2>(toBe<{ a: number }[]>())

// Check LIM-4 (sqlite): WHERE IN chain, depth 3; the innermost level selects the outermost column o.a
const _sqliteIn3 = await sqlite.query(
	`select o.a from t o where o.a in (select l2.a from t l2 where l2.a in (select o.a from t l3))`,
)
expectType<typeof _sqliteIn3>(toBe<{ a: number }[]>())

// Check LIM-4 (sqlite): WHERE IN chain, depth 4; the innermost level selects the outermost column o.a
const _sqliteIn4 = await sqlite.query(
	`select o.a from t o where o.a in (select l2.a from t l2 where l2.a in (select l3.a from t l3 where l3.a in (select o.a from t l4)))`,
)
expectType<typeof _sqliteIn4>(toBe<{ a: number }[]>())

// Check LIM-4 (sqlite): WHERE IN chain, depth 5; the innermost level selects the outermost column o.a
const _sqliteIn5 = await sqlite.query(
	`select o.a from t o where o.a in (select l2.a from t l2 where l2.a in (select l3.a from t l3 where l3.a in (select l4.a from t l4 where l4.a in (select o.a from t l5))))`,
)
expectType<typeof _sqliteIn5>(toBe<{ a: number }[]>())

// Check LIM-4 (sqlite): WHERE IN chain, depth 6; the innermost level selects the outermost column o.a
const _sqliteIn6 = await sqlite.query(
	`select o.a from t o where o.a in (select l2.a from t l2 where l2.a in (select l3.a from t l3 where l3.a in (select l4.a from t l4 where l4.a in (select l5.a from t l5 where l5.a in (select o.a from t l6)))))`,
)
expectType<typeof _sqliteIn6>(toBe<{ a: number }[]>())

// Check LIM-4 (sqlite): WHERE IN chain, depth 7; the innermost level selects the outermost column o.a
const _sqliteIn7 = await sqlite.query(
	`select o.a from t o where o.a in (select l2.a from t l2 where l2.a in (select l3.a from t l3 where l3.a in (select l4.a from t l4 where l4.a in (select l5.a from t l5 where l5.a in (select l6.a from t l6 where l6.a in (select o.a from t l7))))))`,
)
expectType<typeof _sqliteIn7>(toBe<{ a: number }[]>())

// Check LIM-4 (sqlite): WHERE IN chain, depth 8; the innermost level selects the outermost column o.a
const _sqliteIn8 = await sqlite.query(
	`select o.a from t o where o.a in (select l2.a from t l2 where l2.a in (select l3.a from t l3 where l3.a in (select l4.a from t l4 where l4.a in (select l5.a from t l5 where l5.a in (select l6.a from t l6 where l6.a in (select l7.a from t l7 where l7.a in (select o.a from t l8)))))))`,
)
expectType<typeof _sqliteIn8>(toBe<{ a: number }[]>())

// Check LIM-4 (sqlite): EXISTS chain 8 deep, correlated to the outermost level
const _sqliteExists8 = await sqlite.query(
	`select o.a from t o where exists (select 1 as x from t l2 where l2.a = o.a and exists (select 1 as x from t l3 where l3.a = o.a and exists (select 1 as x from t l4 where l4.a = o.a and exists (select 1 as x from t l5 where l5.a = o.a and exists (select 1 as x from t l6 where l6.a = o.a and exists (select 1 as x from t l7 where l7.a = o.a and exists (select 1 as x from t l8 where l8.a = o.a)))))))`,
)
expectType<typeof _sqliteExists8>(toBe<{ a: number }[]>())

// Check LIM-4 (sqlite): subqueries in FROM, depth 1
const _sqliteFrom1 = await sqlite.query(`select a from t`)
expectType<typeof _sqliteFrom1>(toBe<{ a: number }[]>())

// Check LIM-4 (sqlite): CTEs, each inside the previous one, depth 1
const _sqliteCte1 = await sqlite.query(`select a from t`)
expectType<typeof _sqliteCte1>(toBe<{ a: number }[]>())

// Check LIM-4 (sqlite): subqueries in FROM, depth 2
const _sqliteFrom2 = await sqlite.query(`select a from (select a from t) as s1`)
expectType<typeof _sqliteFrom2>(toBe<{ a: number }[]>())

// Check LIM-4 (sqlite): CTEs, each inside the previous one, depth 2
const _sqliteCte2 = await sqlite.query(`with c1 as (select a from t) select a from c1`)
expectType<typeof _sqliteCte2>(toBe<{ a: number }[]>())

// Check LIM-4 (sqlite): subqueries in FROM, depth 3
const _sqliteFrom3 = await sqlite.query(`select a from (select a from (select a from t) as s2) as s1`)
expectType<typeof _sqliteFrom3>(toBe<{ a: number }[]>())

// Check LIM-4 (sqlite): CTEs, each inside the previous one, depth 3
const _sqliteCte3 = await sqlite.query(`with c1 as (with c2 as (select a from t) select a from c2) select a from c1`)
expectType<typeof _sqliteCte3>(toBe<{ a: number }[]>())

// Check LIM-4 (sqlite): subqueries in FROM, depth 4
const _sqliteFrom4 = await sqlite.query(
	`select a from (select a from (select a from (select a from t) as s3) as s2) as s1`,
)
expectType<typeof _sqliteFrom4>(toBe<{ a: number }[]>())

// Check LIM-4 (sqlite): CTEs, each inside the previous one, depth 4
const _sqliteCte4 = await sqlite.query(
	`with c1 as (with c2 as (with c3 as (select a from t) select a from c3) select a from c2) select a from c1`,
)
expectType<typeof _sqliteCte4>(toBe<{ a: number }[]>())

// Check LIM-4 (sqlite): subqueries in FROM, depth 5
const _sqliteFrom5 = await sqlite.query(
	`select a from (select a from (select a from (select a from (select a from t) as s4) as s3) as s2) as s1`,
)
expectType<typeof _sqliteFrom5>(toBe<{ a: number }[]>())

// Check LIM-4 (sqlite): CTEs, each inside the previous one, depth 5
const _sqliteCte5 = await sqlite.query(
	`with c1 as (with c2 as (with c3 as (with c4 as (select a from t) select a from c4) select a from c3) select a from c2) select a from c1`,
)
expectType<typeof _sqliteCte5>(toBe<{ a: number }[]>())

// Check LIM-4 (sqlite): subqueries in FROM, depth 6
const _sqliteFrom6 = await sqlite.query(
	`select a from (select a from (select a from (select a from (select a from (select a from t) as s5) as s4) as s3) as s2) as s1`,
)
expectType<typeof _sqliteFrom6>(toBe<{ a: number }[]>())

// Check LIM-4 (sqlite): CTEs, each inside the previous one, depth 6
const _sqliteCte6 = await sqlite.query(
	`with c1 as (with c2 as (with c3 as (with c4 as (with c5 as (select a from t) select a from c5) select a from c4) select a from c3) select a from c2) select a from c1`,
)
expectType<typeof _sqliteCte6>(toBe<{ a: number }[]>())

// Check LIM-4 (sqlite): subqueries in FROM, depth 7
const _sqliteFrom7 = await sqlite.query(
	`select a from (select a from (select a from (select a from (select a from (select a from (select a from t) as s6) as s5) as s4) as s3) as s2) as s1`,
)
expectType<typeof _sqliteFrom7>(toBe<{ a: number }[]>())

// Check LIM-4 (sqlite): CTEs, each inside the previous one, depth 7
const _sqliteCte7 = await sqlite.query(
	`with c1 as (with c2 as (with c3 as (with c4 as (with c5 as (with c6 as (select a from t) select a from c6) select a from c5) select a from c4) select a from c3) select a from c2) select a from c1`,
)
expectType<typeof _sqliteCte7>(toBe<{ a: number }[]>())

// Check LIM-4 (sqlite): subqueries in FROM, depth 8
const _sqliteFrom8 = await sqlite.query(
	`select a from (select a from (select a from (select a from (select a from (select a from (select a from (select a from t) as s7) as s6) as s5) as s4) as s3) as s2) as s1`,
)
expectType<typeof _sqliteFrom8>(toBe<{ a: number }[]>())

// Check LIM-4 (sqlite): CTEs, each inside the previous one, depth 8
const _sqliteCte8 = await sqlite.query(
	`with c1 as (with c2 as (with c3 as (with c4 as (with c5 as (with c6 as (with c7 as (select a from t) select a from c7) select a from c6) select a from c5) select a from c4) select a from c3) select a from c2) select a from c1`,
)
expectType<typeof _sqliteCte8>(toBe<{ a: number }[]>())

// Check LIM-4 (sqlite): scalar subqueries in the select list, 1 deep
const _sqliteScalar1 = await sqlite.query(`select (select max(a) from t) as x from t`)
expectType<typeof _sqliteScalar1>(toBe<{ x: number | null }[]>())

// Check LIM-4 (sqlite): scalar subqueries in the select list, 2 deep
const _sqliteScalar2 = await sqlite.query(`select (select (select max(a) from t) as x from t) as x from t`)
expectType<typeof _sqliteScalar2>(toBe<{ x: number | null }[]>())

// Check LIM-4 (sqlite): scalar subqueries in the select list, 3 deep
const _sqliteScalar3 = await sqlite.query(
	`select (select (select (select max(a) from t) as x from t) as x from t) as x from t`,
)
expectType<typeof _sqliteScalar3>(toBe<{ x: number | null }[]>())

// Check LIM-4 (sqlite): scalar subqueries in the select list, 4 deep
const _sqliteScalar4 = await sqlite.query(
	`select (select (select (select (select max(a) from t) as x from t) as x from t) as x from t) as x from t`,
)
expectType<typeof _sqliteScalar4>(toBe<{ x: number | null }[]>())
