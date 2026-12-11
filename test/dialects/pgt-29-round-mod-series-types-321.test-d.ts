// #321 (PGT-29, PGT-32): PostgreSQL's signatures, not the first argument's type: round(x, n) / trunc(x, n) exist only
// for numeric and return numeric; mod and generate_series take the common type of their arguments (integer with
// bigint is bigint). postgres.js returns numeric and bigint as strings.
import { sqlMigrations } from "../../src/core/sql-database.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"
import { mockDriver } from "../test-utils/test-databases.ts"

const db = sqlMigrations({ driver: mockDriver })
	.apply(
		`create table a (qty integer not null, big bigint not null, f double precision not null, n numeric, s smallint not null);`,
	)
	.database()

// PGT-29: the repro of #321
const _r = await db.query(`select round(qty, 2) as r, mod(qty, big) as m, generate_series(1, big) as g from a`)
expectType<typeof _r>(toBe<{ r: string; m: string; g: string }[]>())

// PGT-29: one-argument round / trunc keep the argument's type; two-argument ones are numeric
const _one = await db.query(
	`select round(qty) as a, trunc(n) as b, round(n, 1) as c, trunc(qty, 1) as d, round(:x, 2) as e from a`,
	{ x: "1.25" },
)
expectType<typeof _one>(toBe<{ a: number; b: string | null; c: string | null; d: string; e: string }[]>())

// PGT-29: mod of equal types stays; of unlike numeric types the wider one
const _mod = await db.query(
	`select mod(qty, 3) as a, mod(s, qty) as b, mod(qty, n) as c, mod(big, qty) as d, mod(s, s) as e from a`,
)
expectType<typeof _mod>(toBe<{ a: number; b: number; c: string | null; d: string; e: number }[]>())

// PGT-32: generate_series of integers is integer, with a bigint or numeric bound the wider type
const _gs = await db.query(
	`select generate_series(1, 10) as a, generate_series(qty, big) as b, generate_series(1, 10, 2) as c, generate_series(1.5, 3) as d from a`,
)
expectType<typeof _gs>(toBe<{ a: number; b: string; c: number; d: string }[]>())

// PGT-32: generate_series in FROM with a bigint bound is bigint
const _from = await db.query(`select g from generate_series(1, 3000000000) as g`)
expectType<typeof _from>(toBe<{ g: string }[]>())
