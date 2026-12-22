// SEL-50, CORE-30, PGT-27, SQLT-46, SQLT-85 (#407): edge cases beyond the Check lines (those are the test agent's,
// METHOD §6.5): mixed plain keys and grouping-set forms, nested GROUPING SETS, output positions and expression keys,
// HAVING narrowing a rolled-up key, `()` alone, errors inside the forms; the bit operators' parameters and operands.
import { sqlMigrations, type GetQueryError } from "../../src/core/sql-database.ts"
import { mockDriver, sqliteDriver, sqliteBigintDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

type Code<E> = E extends { __sql_parser_error_code__: infer C } ? C : E

const db = sqlMigrations({ driver: mockDriver })
	.apply(
		`create table s (region text not null, city text not null, amount integer not null, rollup integer not null);
create view v as select region, city, count(*) as n from s group by cube (region, city);`,
	)
	.database()
type Err<S extends string> = Code<GetQueryError<typeof db, S>>

// --- SEL-50: which keys are nullable -------------------------------------------------------------------------------
const _mixed = await db.query(`select region, sum(amount) as t from s group by rollup (city), region`)
expectType<typeof _mixed>(toBe<{ region: string; t: string | null }[]>()) // CORE-30: a ROLLUP never qualifies
const _kept = await db.query(`select region, city from s group by grouping sets ((region, city), (region))`)
expectType<typeof _kept>(toBe<{ region: string; city: string | null }[]>())
const _nested = await db.query(
	`select region, city from s group by grouping sets (region, rollup (city), cube ((region, city)), grouping sets ((), (city)))`,
)
expectType<typeof _nested>(toBe<{ region: string | null; city: string | null }[]>())
const _expr = await db.query(
	`select lower(city) as l, upper(region), sum(amount) as t from s group by rollup (lower(city)), 2`,
)
expectType<typeof _expr>(toBe<{ l: string | null; upper: string; t: string | null }[]>())
const _qualifying = await db.query(
	`select region, sum(amount) as t from s group by grouping sets ((region), (region, city))`,
)
expectType<typeof _qualifying>(toBe<{ region: string; t: string }[]>()) // CORE-30: no set is empty
const _pos = await db.query(`select region, city from s group by rollup (1), 2`)
expectType<typeof _pos>(toBe<{ region: string | null; city: string }[]>())
const _having = await db.query(
	`select region, sum(amount) as t from s group by rollup (region) having region is not null`,
)
expectType<typeof _having>(toBe<{ region: string; t: string | null }[]>())
const _empty = await db.query(`select count(*) as c, sum(amount) as t from s group by ()`)
expectType<typeof _empty>(toBe<{ c: string; t: string | null }[]>())
const _column = await db.query(`select region, rollup from s group by grouping sets ((region, rollup), (region))`)
expectType<typeof _column>(toBe<{ region: string; rollup: number | null }[]>())
const _view = await db.query(`select * from v`)
expectType<typeof _view>(toBe<{ region: string | null; city: string | null; n: string }[]>())
const _cte = await db.query(
	`with t as (select region, sum(amount) as x from s group by rollup (region)) select region, x from t`,
)
expectType<typeof _cte>(toBe<{ region: string | null; x: string | null }[]>())

// --- SEL-50: errors in the forms -----------------------------------------------------------------------------------
expectType<Err<`select city from s group by rollup (region)`>>(toBe<3403>())
expectType<Err<`select grouping(amount) from s group by region`>>(toBe<3419>()) // PGT-52
expectType<Err<`select region from s group by rollup (nosuch)`>>(toBe<2300>())
expectType<Err<`select region from s group by rollup (region`>>(toBe<1008>())
expectType<Err<`select region from s group by ()`>>(toBe<3403>())

// --- SEL-50, PGT-27 on SQLite; SQLT-85 -----------------------------------------------------------------------------
const lite = sqlMigrations({ driver: sqliteDriver })
	.apply(`create table t (id integer primary key, name text, score real not null, n numeric, b blob)`)
	.database()
type LErr<S extends string> = Code<GetQueryError<typeof lite, S>>
expectType<LErr<`select id from t group by cube (id)`>>(toBe<1900>())
expectType<LErr<`select id from t group by grouping sets ((id))`>>(toBe<1900>())
expectType<LErr<`select id from t group by ()`>>(toBe<1900>())
expectType<LErr<`select stddev(score) from t`>>(toBe<3619>())
const _bits = await lite.query(`select score | 1 as a, n >> 1 as b, ~score as c, id | null as d, 1.7 & 3 as e from t`)
expectType<typeof _bits>(toBe<{ a: number; b: number | null; c: number; d: number | null; e: number }[]>())
const _param = await lite.query(`select id & :p as a, :q << score as b from t`, { p: 1, q: 2 })
expectType<typeof _param>(toBe<{ a: number; b: number }[]>())
expectType<LErr<`select b & 1 from t`>>(toBe<2501>())
expectType<LErr<`select ~name from t`>>(toBe<2501>())
expectType<LErr<`select 'a' | 1 from t`>>(toBe<2501>())
const big = sqlMigrations({ driver: sqliteBigintDriver }).apply(`create table t (id integer primary key)`).database()
const _bigBits = await big.query(`select ~id as a, id << 1 as b from t`)
expectType<typeof _bigBits>(toBe<{ a: bigint; b: bigint }[]>())

// --- PGT-27; SQLT-85's prefix `~` on PostgreSQL -------------------------------------------------------------------
const _stats = await db.query(
	`select variance(amount::numeric) as a, stddev_samp(amount::bigint) as b, var_samp(amount::real) as c, stddev_pop(amount) as d from s group by region`,
)
expectType<typeof _stats>(toBe<{ a: string | null; b: string | null; c: number | null; d: string | null }[]>())
expectType<Err<`select stddev() from s`>>(toBe<3601>())
const _not = await db.query(`select ~amount as a, ~amount::bigint as b from s`)
expectType<typeof _not>(toBe<{ a: number; b: string }[]>())
