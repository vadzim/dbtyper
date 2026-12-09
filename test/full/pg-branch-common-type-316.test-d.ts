// #316 (PGT-3, EXPR-20, EXPR-21, FN-8, EXPR-Q4): PostgreSQL's CASE, COALESCE and ARRAY[…] take the common type of
// their branches (docs 10.5 "UNION, CASE, and Related Constructs"): numeric ones widen along the numeric hierarchy, so
// an integer branch next to a bigint / numeric one gives a string (PGT-3). Each expected type was checked with
// `pg_typeof` on PostgreSQL 17.
import { sqlMigrations } from "../../src/core/sql-database.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"
import { mockDriver, sqliteDriver } from "../test-utils/test-databases.ts"

const pg = sqlMigrations({ driver: mockDriver })
	.apply(
		`create type mood as enum ('sad', 'ok');
		create table a (id integer primary key, note text, qty integer not null, big bigint not null, price numeric not null,
			s smallint not null, r real not null, d double precision not null, nq integer, m mood, tags text[]);`,
	)
	.database()

// The repro of #316: numeric, bigint, numeric, bigint, numeric, bigint[], numeric[]
const _repro = await pg.query(`select
	case when qty > 1 then qty else price end as c1,
	case when qty > 1 then qty else big end as c2,
	case when qty > 1 then 1 else 2.5 end as c3,
	coalesce(note::int, big) as c4,
	coalesce(qty, 1.5) as c5,
	array[qty, big] as a1,
	array[qty, 1.5] as a2
from a`)
expectType<typeof _repro>(
	toBe<{ c1: string; c2: string; c3: string; c4: string; c5: string; a1: readonly string[]; a2: readonly string[] }[]>(),
)
const _total = await pg.query(`select case when count(*) = 0 then 0 else sum(qty) end as total from a`)
expectType<typeof _total>(toBe<{ total: string | null }[]>())

// EXPR-20: the widest wins wherever it stands; real / double precision win over numeric (numbers again)
const _order = await pg.query(`select
	case when qty > 1 then big when qty > 2 then qty else s end as b,
	case when qty > 1 then s else qty end as i,
	case when qty > 1 then price else r end as rl,
	case when qty > 1 then big else d end as dp,
	case qty when 1 then qty when 2 then price end as simple,
	coalesce(s, r) as cr,
	coalesce(nq, big, price) as cn,
	array[price, r] as ar
from a`)
expectType<typeof _order>(
	toBe<
		{
			b: string
			i: number
			rl: number
			dp: number
			simple: string | null
			cr: number
			cn: string
			ar: readonly number[]
		}[]
	>(),
)

// EXPR-21, FN-8: nullability is unchanged; the NULL literal takes no part in the type
const _nulls = await pg.query(`select
	case when qty > 1 then nq else big end as n1,
	case when qty > 1 then null else qty end as n2,
	coalesce(null, nq, big) as n3,
	coalesce(nq, null) as n4
from a`)
expectType<typeof _nulls>(toBe<{ n1: string | null; n2: number | null; n3: string; n4: number | null }[]>())

// FN-8: a coalesce keeps its first argument's own shape when no widening applies (enum labels, array elements)
const _shapes = await pg.query(`select coalesce(m, 'ok') as e, coalesce(tags, array['x']) as t, coalesce(qty, s) as q from a`)
expectType<typeof _shapes>(toBe<{ e: "sad" | "ok"; t: readonly string[]; q: number }[]>())

// #316: an ARRAY[…] element is nullable when any element is
const _arrNull = await pg.query(`select array[qty, nq] as a, array[nq, big] as b from a`)
expectType<typeof _arrNull>(toBe<{ a: readonly (number | null)[]; b: readonly (string | null)[] }[]>())

// SQLite (SQLT-35): branches are all numbers either way
const lite = sqlMigrations({ driver: sqliteDriver })
	.apply(`create table a (qty integer not null, r real not null)`)
	.database()
const _lite = await lite.query(`select case when qty > 1 then qty else r end as c, coalesce(qty, r) as k from a`)
expectType<typeof _lite>(toBe<{ c: number; k: number }[]>())
