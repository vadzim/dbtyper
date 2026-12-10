// #316 (PGT-3, EXPR-20, EXPR-21): PostgreSQL's CASE and ARRAY[…] take the common type of their branches (docs 10.5 "UNION, CASE, and Related Constructs"): numeric ones widen along the numeric hierarchy, so
// an integer branch next to a bigint / numeric one gives a string (PGT-3). Each expected type was checked with
// `pg_typeof` on PostgreSQL 17. COALESCE (FN-8) follows in the remainder issue of #316.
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
	array[qty, big] as a1,
	array[qty, 1.5] as a2
from a`)
expectType<typeof _repro>(
	toBe<{ c1: string; c2: string; c3: string; a1: readonly string[]; a2: readonly string[] }[]>(),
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
			ar: readonly number[]
		}[]
	>(),
)

// EXPR-21: nullability is unchanged; the NULL literal takes no part in the type; other classes keep their shape
const _nulls = await pg.query(`select
	case when qty > 1 then nq else big end as n1,
	case when qty > 1 then null else qty end as n2,
	case when qty > 1 then big else nq end as n3,
	case when qty > 1 then m else 'ok' end as e,
	case when qty > 1 then tags else array['x'] end as t
from a`)
expectType<typeof _nulls>(
	toBe<
		{
			n1: string | null
			n2: number | null
			n3: string | null
			e: "sad" | "ok" | null
			t: readonly string[] | null
		}[]
	>(),
)

// #316: an ARRAY[…] element is nullable when any element is
const _arrNull = await pg.query(`select array[qty, nq] as a, array[nq, big] as b from a`)
expectType<typeof _arrNull>(toBe<{ a: readonly (number | null)[]; b: readonly (string | null)[] }[]>())

// #316 review: nested arrays widen element-wise, a NULL element takes no part in the type, a big literal is bigint
const _edges = await pg.query(`select
	array[array[qty], array[big]] as nested,
	case when qty > 1 then array[qty] else array[big] end as arrs,
	array[null, big] as nb,
	array[qty, null] as qn,
	case when qty > 1 then 1 else 5000000000 end as lit,
	case when qty > 1 then (case when qty > 2 then s else qty end) else price end as nest
from a`)
expectType<typeof _edges>(
	toBe<
		{
			nested: readonly (readonly string[])[]
			arrs: readonly string[]
			nb: readonly (string | null)[]
			qn: readonly (number | null)[]
			lit: string
			nest: string
		}[]
	>(),
)

// SQLite (SQLT-35): branches are all numbers either way
const lite = sqlMigrations({ driver: sqliteDriver })
	.apply(`create table a (qty integer not null, r real not null)`)
	.database()
const _lite = await lite.query(`select case when qty > 1 then qty else r end as c from a`)
expectType<typeof _lite>(toBe<{ c: number }[]>())
