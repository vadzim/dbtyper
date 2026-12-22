// #330 (FN-8, PGT-3): PostgreSQL resolves COALESCE like CASE (docs 10.5 "UNION, CASE, and Related Constructs"): numeric
// arguments widen along the numeric hierarchy, so an integer next to a bigint / numeric gives a string (PGT-3). Every
// expected type was checked with `pg_typeof` on PostgreSQL 16: bigint, numeric, numeric, real, bigint, integer, real.
import { sqlMigrations } from "../../src/core/sql-database.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"
import { mockDriver, sqliteDriver } from "../test-utils/test-databases.ts"

const pg = sqlMigrations({ driver: mockDriver })
	.apply(
		`create type mood as enum ('sad', 'ok');
		create table a (note text, qty integer not null, big bigint not null, price numeric not null, s smallint not null,
			r real not null, nq integer, m mood, tags text[]);`,
	)
	.database()

// The repro of #330: was `number` for all of them, PostgreSQL returns bigint / numeric (a string in postgres.js)
const _repro = await pg.query(`select
	coalesce(note::int, big) as c1,
	coalesce(qty, 1.5) as c2,
	coalesce(nq, big, price) as c3,
	coalesce(null, nq, big) as c4
from a`)
expectType<typeof _repro>(toBe<{ c1: string; c2: string; c3: string; c4: string }[]>())

// Real and narrower types stay numbers; the wider one wins wherever it stands
const _numbers = await pg.query(`select coalesce(s, r) as a, coalesce(qty, 1) as b, coalesce(r, price) as c from a`)
expectType<typeof _numbers>(toBe<{ a: number; b: number; c: number }[]>())
const _late = await pg.query(`select coalesce(nq, nq, big) as a from a`)
expectType<typeof _late>(toBe<{ a: string }[]>())

// The first argument's own shape stays when nothing is wider: enum labels, array elements, nullability (CORE-2)
const _shape = await pg.query(
	`select coalesce(m, 'ok') as m, coalesce(tags, '{}') as t, coalesce(nq, note::int) as n from a`,
)
expectType<typeof _shape>(toBe<{ m: "sad" | "ok"; t: readonly string[]; n: number | null }[]>())

// SQLite keeps its own `common` rule (SQLT-35): unchanged by #330
const lite = sqlMigrations({ driver: sqliteDriver })
	.apply(`create table a (qty integer not null, r real not null, nq integer)`)
	.database()
const _lite = await lite.query(`select coalesce(nq, qty) as a, coalesce(nq, r) as b from a`)
expectType<typeof _lite>(toBe<{ a: number; b: number }[]>())
