// #319 (SQLT-35, SQLT-46, SQLT-49; SQLT-Q22 for now A): SQLite returns NULL where PostgreSQL raises an error: `/` and
// `%` by zero, sqrt / pow / power / ln / log / log10 / log2 / mod out of domain, json_type / json_array_length with a
// missing path. These are typed nullable; PostgreSQL keeps its non-null results.
import { sqlMigrations, type JsonText } from "../../src/core/sql-database.ts"
import { mockDriver, sqliteBigintDriver, sqliteDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

const ddl = `create table t (id integer primary key, name text not null, nick text, age integer, score real not null);`
const db = sqlMigrations({ driver: sqliteDriver }).apply(ddl).database()
const big = sqlMigrations({ driver: sqliteBigintDriver }).apply(ddl).database()

// Check SQLT-35: `select 7 / 2 as a, 7 / 2.0 as b` → `{ a: bigint; b: number }` (integer division, real division)
const _div = await big.query(`select 7 / 2 as a, 7 / 2.0 as b`)
expectType<typeof _div>(toBe<{ a: bigint; b: number }[]>())

// Check SQLT-35: on `t` of SQLT-44: `select score / score as c, score % 2 as d, 7 / 0 as e from t`
const _zero = await db.query(`select score / score as c, score % 2 as d, 7 / 0 as e from t`)
expectType<typeof _zero>(toBe<{ c: number | null; d: number; e: number | null }[]>())

// SQLT-35: a divisor that is not a non-zero number literal makes the result nullable, also inside a longer run
const _runs = await db.query(
	`select id * 2 / age as a, id * 2 / 4 * 3 as b, id % id as c, 1 / 0.0 as d, 1 / 1e3 as e, 1 / 10 as f, 1 / 0e5 as g, score / -2 as h, id / 2 * id / id as i from t`,
)
expectType<typeof _runs>(
	toBe<
		{
			a: number | null
			b: number
			c: number | null
			d: number | null
			e: number
			f: number
			g: number | null
			h: number
			i: number | null
		}[]
	>(),
)

// SQLT-35: `%` works on integers, so a fractional divisor (cast to 0 when below 1) makes it nullable
const _modFrac = await db.query(`select score % 0.5 as a, id % 1.5 as b, id % 2 as c, id % -3 as d from t`)
expectType<typeof _modFrac>(toBe<{ a: number | null; b: number | null; c: number; d: number }[]>())

// Check SQLT-46: on `t` of SQLT-44
const _num = await db.query(
	`select abs(age) as a, abs(score) as b, round(score) as c, sign(age) as d, random() as e, max(age, 3) as f, min(score, 1) as g, max(name, nick) as h, sqrt(score) as i, pi() as j from t`,
)
expectType<typeof _num>(
	toBe<
		{
			a: number | null
			b: number
			c: number
			d: number | null
			e: number
			f: number | null
			g: number
			h: string | null
			i: number | null
			j: number
		}[]
	>(),
)

// SQLT-46: sqrt, pow, power, ln, log, log10, log2 and mod are nullable (NULL out of domain); exp is not
const _dom = await db.query(
	`select pow(score, 0.5) as a, power(score, 2) as b, ln(score) as c, log(score) as d, log10(score) as e, log2(score) as f, mod(id, 2) as g, exp(score) as h from t`,
)
expectType<typeof _dom>(
	toBe<
		{
			a: number | null
			b: number | null
			c: number | null
			d: number | null
			e: number | null
			f: number | null
			g: number | null
			h: number
		}[]
	>(),
)

// Check SQLT-49: on `t` of SQLT-44
const _json = await db.query(
	`select json_array(1, 2) as a, json_object('a', name) as b, json_array_length(nick) as c, json_valid(name) as d, json_extract(nick, '$.a') as e, json_type(name) as f, json_type(name, '$.a') as g from t`,
)
expectType<typeof _json>(
	toBe<
		{
			// typed JSON (#272, JSON-15): the text of a built JSON value carries its shape
			a: JsonText<readonly [number, number]>
			b: JsonText<{ a: string }>
			c: number | null
			d: number
			e: string | number | Uint8Array | null
			f: string
			g: string | null
		}[]
	>(),
)

// SQLT-49: json_array_length with a path is nullable; without one it follows its argument
const _len = await db.query(`select json_array_length(name) as a, json_array_length(name, '$.a') as b from t`)
expectType<typeof _len>(toBe<{ a: number; b: number | null }[]>())

// PGT-29: PostgreSQL raises an error for a zero divisor, so its results stay non-null
const pg = sqlMigrations({ driver: mockDriver })
	.apply(`create table t (id integer primary key, qty integer not null);`)
	.database()
const _pg = await pg.query(`select qty / qty as a, qty % qty as b from t`)
expectType<typeof _pg>(toBe<{ a: number; b: number }[]>())
