// #407 (SEL-50, PGT-27): Check tests written before the feature (METHOD 6.5); skipped until #407 is built. When built,
// rename this file to *.test-d.ts.
// SEL-50: ROLLUP / CUBE / GROUPING SETS in GROUP BY (PostgreSQL), nullable keys, grouping(); `dbtyper:1900` on SQLite.
// PGT-27: stddev / variance family.
import { sqlMigrations, type GetQueryError } from "../../src/core/sql-database.ts"
import { mockDriver, sqliteDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

type Code<E> = E extends { __sql_parser_error_code__: infer C } ? C : E

const pg = sqlMigrations({ driver: mockDriver })
	.apply(`create table s (region text not null, city text not null, amount integer not null);`)
	.database()
const _lite = sqlMigrations({ driver: sqliteDriver })
	.apply(`create table s (region text not null, city text not null, amount integer not null);`)
	.database()

// Check SEL-50: PostgreSQL `create table s (region text not null, city text not null, amount integer not null)`;
// `select region, city, sum(amount) as total, grouping(region, city) as g from s group by rollup (region, city)`
// → `{ region: string | null; city: string | null; total: string | null; g: number }[]`
const _rollup = await pg.query(
	`select region, city, sum(amount) as total, grouping(region, city) as g from s group by rollup (region, city)`,
)
expectType<typeof _rollup>(toBe<{ region: string | null; city: string | null; total: string | null; g: number }[]>())

// Check SEL-50: `… group by region, cube (city)` → `region: string`, `city: string | null`
const _cube = await pg.query(
	`select region, city, sum(amount) as total, grouping(region, city) as g from s group by region, cube (city)`,
)
// (plain key `region` → the GROUP BY qualifies, CORE-30: `total` is non-null)
expectType<typeof _cube>(toBe<{ region: string; city: string | null; total: string; g: number }[]>())

// Check SEL-50: `… group by grouping sets ((region), (city))` → both nullable; no set is empty, so the GROUP BY
// qualifies (CORE-30, a464e53) and `sum(amount)` is non-null
const _sets = await pg.query(
	`select region, city, sum(amount) as total, grouping(region, city) as g from s group by grouping sets ((region), (city))`,
)
expectType<typeof _sets>(toBe<{ region: string | null; city: string | null; total: string; g: number }[]>())

// Check SEL-50: SQLite chain `… group by rollup (region)` → `dbtyper:1900`
expectType<Code<GetQueryError<typeof _lite, `select region, sum(amount) as total from s group by rollup (region)`>>>(
	toBe<1900>(),
)

// SEL-50 (product text, beyond the stated Check): CUBE and GROUPING SETS are 1900 on SQLite too, as is grouping()
expectType<Code<GetQueryError<typeof _lite, `select region from s group by cube (region)`>>>(toBe<1900>())
expectType<Code<GetQueryError<typeof _lite, `select region from s group by grouping sets ((region), ())`>>>(
	toBe<1900>(),
)
expectType<Code<GetQueryError<typeof _lite, `select grouping(region) as g from s group by region`>>>(toBe<1900>())

// SEL-50 (product text): `()` in GROUPING SETS, nesting of ROLLUP / CUBE, a key missing from one set is nullable
const _empty = await pg.query(`select region, count(*) as c from s group by grouping sets ((region), ())`)
expectType<typeof _empty>(toBe<{ region: string | null; c: string }[]>())
const _nested = await pg.query(`select region, city from s group by grouping sets (rollup (region), cube (city))`)
expectType<typeof _nested>(toBe<{ region: string | null; city: string | null }[]>())

// SEL-50 (product text, a464e53): grouping() follows PGT-52: an argument that is not a key is 3419
// Check PGT-52: `select grouping(id) from users group by name` → dbtyper:3419 (same shape on `s`)
expectType<Code<GetQueryError<typeof pg, `select grouping(amount) as g from s group by rollup (region)`>>>(toBe<3419>())

// Check SEL-50: with `users` (primary key `id`), `select u.name from users u group by rollup (u.id)` → dbtyper:3403 (PGT-44)
const _pgUsers = sqlMigrations({ driver: mockDriver })
	.apply(`create table users (id integer primary key, name text not null);`)
	.database()
expectType<Code<GetQueryError<typeof _pgUsers, `select u.name from users u group by rollup (u.id)`>>>(toBe<3403>())

// Check CORE-30: PostgreSQL `s (region text not null, city text not null, amount integer not null)`:
// `select region, sum(amount) as t from s group by region, cube (city)` → `t: string` (non-null);
// `… group by rollup (region)` → `t: string | null`
const _core30Cube = await pg.query(`select region, sum(amount) as t from s group by region, cube (city)`)
expectType<typeof _core30Cube>(toBe<{ region: string; t: string }[]>())
const _core30Rollup = await pg.query(`select region, sum(amount) as t from s group by rollup (region)`)
expectType<typeof _core30Rollup>(toBe<{ region: string | null; t: string | null }[]>())

// Check PGT-27: `select stddev(amount) as a, var_pop(price) as b from s` (`amount integer not null`,
// `price double precision not null`) → `{ a: string | null; b: number | null }`
const agg = sqlMigrations({ driver: mockDriver })
	.apply(`create table s (amount integer not null, price double precision not null);`)
	.database()
const _agg = await agg.query(`select stddev(amount) as a, var_pop(price) as b from s`)
expectType<typeof _agg>(toBe<{ a: string | null; b: number | null }[]>())

// PGT-27 (product text): all six forms; integer types and numeric → numeric (string), real / double precision → number
const more = sqlMigrations({ driver: mockDriver })
	.apply(`create table m (i smallint not null, n numeric not null, r real not null, d double precision not null);`)
	.database()
const _more = await more.query(
	`select stddev_samp(i) as a, stddev_pop(n) as b, variance(r) as c, var_samp(d) as e, stddev(n) as f, var_pop(i) as g from m`,
)
expectType<typeof _more>(
	toBe<
		{ a: string | null; b: string | null; c: number | null; e: number | null; f: string | null; g: string | null }[]
	>(),
)
