// PGT-51, FN-Q13 A, EXPR-12, CORE-2, SEL-47, SQLT-53 (spec PR #42, #298): WITHIN GROUP,
// IS [NOT] TRUE|FALSE|UNKNOWN and CTE MATERIALIZED hints. The Check lines of verification/postgres.md, expressions.md,
// select.md and sqlite.md.
import { sqlMigrations, type GetQueryError } from "../../src/core/sql-database.ts"
import { mockDriver, sqliteDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

type Code<E> = E extends { __sql_parser_error_code__: infer C } ? C : E

const schema = `create table users (id integer primary key, name text not null, email text, active boolean not null);
create table m (v double precision not null, n integer not null, d interval not null, k text not null);
create table f (b boolean);
create table uk (unknown integer)`
const pg = sqlMigrations({ driver: mockDriver }).apply(schema).database()
const lite = sqlMigrations({ driver: sqliteDriver })
	.apply(
		`create table users (id integer primary key, name text not null, email text, "unknown" integer);
create table f (b integer, name text)`,
	)
	.database()
type PgErr<S extends string> = Code<GetQueryError<typeof pg, S>>
type LiteErr<S extends string> = Code<GetQueryError<typeof lite, S>>

// PGT-51
const _w = await pg.query(
	`select percentile_cont(0.5) within group (order by v) as p, percentile_cont(0.5) within group (order by d) as q, percentile_disc(0.9) within group (order by n) as r, mode() within group (order by k) as s from m`,
)
expectType<typeof _w>(toBe<Array<{ p: number | null; q: string | null; r: number | null; s: string | null }>>())
const _wa = await pg.query(
	`select percentile_cont(array[0.25, 0.75]) within group (order by v) as a, percentile_cont(0.5) within group (order by v) filter (where n > 1) as f from m`,
)
expectType<typeof _wa>(toBe<Array<{ a: readonly number[] | null; f: number | null }>>())
expectType<PgErr<`select percentile_cont(0.5) from m`>>(toBe<3642>())
expectType<PgErr<`select percentile_cont(0.5) over () from m`>>(toBe<3642>())
expectType<PgErr<`select percentile_cont(0.5) within group (order by v) over () from m`>>(toBe<3642>())
expectType<PgErr<`select percentile_cont(0.5) within group (order by v, n) from m`>>(toBe<3642>())
expectType<PgErr<`select max(v) within group (order by v) from m`>>(toBe<3641>())
expectType<PgErr<`select lower(k) within group (order by v) from m`>>(toBe<3641>())
// FN-Q13 A: hypothetical-set aggregates are 3641
expectType<PgErr<`select rank(1) within group (order by v) from m`>>(toBe<3641>())
expectType<PgErr<`select percentile_cont(0.5) within group (order by k) from m`>>(toBe<3644>())
expectType<PgErr<`select percentile_cont('x') within group (order by v) from m`>>(toBe<3644>())
expectType<PgErr<`select percentile_cont(0.5) within group (order by ghost) from m`>>(toBe<2300>())
// SEL-27: the select becomes grouped; CORE-31: a scalar subquery of it is one row
expectType<PgErr<`select k, percentile_disc(0.5) within group (order by n) from m`>>(toBe<3403>())
const _sub = await pg.query(`select (select percentile_disc(0.5) within group (order by n) from m) as x`)
expectType<typeof _sub>(toBe<Array<{ x: number | null }>>())
// PGT-51 parameter fraction is typed number
const _p = await pg.query(`select percentile_cont($1) within group (order by v) as p from m`, [0.5])
expectType<typeof _p>(toBe<Array<{ p: number | null }>>())
// SQLT-53 / PGT-51 SQLite
expectType<LiteErr<`select mode() within group (order by name) from users`>>(toBe<1900>())
expectType<LiteErr<`select percentile_cont(0.5) within group (order by id) from users`>>(toBe<1900>())

// EXPR-12 (spec 89e5e7c: IS [NOT] TRUE|FALSE|UNKNOWN, EXPR-Q11 A), CORE-2
const _t = await pg.query(`select b is true as x, b is not unknown as y from f`)
expectType<typeof _t>(toBe<Array<{ x: boolean; y: boolean }>>())
const _t2 = await pg.query(
	`select id from users where active is not false and (email is null) is not true and not active is false`,
)
expectType<typeof _t2>(toBe<Array<{ id: number }>>())
// EXPR-12: a non-boolean operand stays 5002 / 5003
expectType<PgErr<`select name is true from users`>>(toBe<5002>())
expectType<PgErr<`select name is not unknown from users`>>(toBe<5003>())
expectType<PgErr<`select (b is 2) as x from f`>>(toBe<5002>())
expectType<PgErr<`select (b is not 2) as x from f`>>(toBe<5003>())
const _tn = await pg.query(`select null is true as x, null::boolean is unknown as y from f`)
expectType<typeof _tn>(toBe<Array<{ x: boolean; y: boolean }>>())
// EXPR-12: a boolean parameter, and bind like IS NULL (tighter than NOT / AND)
const _tp = await pg.query(`select id from users where $1 is true and id > 1`, [true])
expectType<typeof _tp>(toBe<Array<{ id: number }>>())
// SQLite: `IS [NOT] <value>` (SQLT-33), so `unknown` is a column name (EXPR-12)
const _l = await lite.query(`select b is true as x, name is not false as y from f`)
expectType<typeof _l>(toBe<Array<{ x: number; y: number }>>())
expectType<LiteErr<`select b is unknown from f`>>(toBe<2300>())
const _lu = await lite.query(`select id from users where email is not unknown and "unknown" is unknown`)
expectType<typeof _lu>(toBe<Array<{ id: number }>>())
const _lq = await lite.query(`select id from users where email is "unknown"`)
expectType<typeof _lq>(toBe<Array<{ id: number }>>())

// SEL-47
const _m = await pg.query(
	`with a as materialized (select id from users), b as not materialized (select id from users) select a.id from a join b on b.id = a.id`,
)
expectType<typeof _m>(toBe<Array<{ id: number }>>())
const _lm = await lite.query(`with a as materialized (select id from users) select * from a`)
expectType<typeof _lm>(toBe<Array<{ id: number }>>())
const _lm2 = await lite.query(`with a as not materialized (select id from users) select * from a`)
expectType<typeof _lm2>(toBe<Array<{ id: number }>>())
const _r = await pg.query(
	`with recursive t(n) as materialized (select 1 union all select n + 1 from t where n < 3) select n from t`,
)
expectType<typeof _r>(toBe<Array<{ n: number }>>())
expectType<PgErr<`with a as materialised (select id from users) select * from a`>>(toBe<1116>())
expectType<LiteErr<`with a as materialised (select id from users) select * from a`>>(toBe<1116>())
expectType<PgErr<`with a as not (select id from users) select * from a`>>(toBe<1116>())

// EXPR-12: the bare word is only special after IS [NOT]; a column named unknown still works in PostgreSQL
const _uk = await pg.query(`select unknown from uk where unknown is not null and (unknown > 1) is not unknown`)
expectType<typeof _uk>(toBe<Array<{ unknown: number }>>())
