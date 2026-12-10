// #320 (PGT-33, SQLT-51): first_value / last_value over a frame that may hold no row (it does not reach the current
// row, or excludes it) return NULL for a non-null column; both dialects. The default frame and a frame that holds the
// current row keep the argument's nullability.
import { sqlMigrations } from "../../src/core/sql-database.ts"
import { mockDriver, sqliteDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

const schema = `create table t (id integer primary key, qty integer not null, note text);`
const pg = sqlMigrations({ driver: mockDriver }).apply(schema).database()
const lite = sqlMigrations({ driver: sqliteDriver }).apply(schema).database()

// PGT-33, SQLT-51: the repro of #320, frames after and before the current row
const empty = `select
  first_value(qty) over (order by id rows between 1 following and 2 following) as fv,
  last_value(qty)  over (order by id rows between 2 preceding and 1 preceding) as lv
from t` as const
const _pgEmpty = await pg.query(empty)
expectType<typeof _pgEmpty>(toBe<{ fv: number | null; lv: number | null }[]>())
const _liteEmpty = await lite.query(empty)
expectType<typeof _liteEmpty>(toBe<{ fv: number | null; lv: number | null }[]>())

// PGT-33, SQLT-51: a start FOLLOWING up to the end; EXCLUDE CURRENT ROW / GROUP
const other = `select
  first_value(qty) over (order by id rows between 1 following and unbounded following) as a,
  last_value(qty) over (order by id rows between current row and current row exclude current row) as b,
  first_value(qty) over (order by id groups between current row and current row exclude group) as c
from t` as const
const _pgOther = await pg.query(other)
expectType<typeof _pgOther>(toBe<{ a: number | null; b: number | null; c: number | null }[]>())
const _liteOther = await lite.query(other)
expectType<typeof _liteOther>(toBe<{ a: number | null; b: number | null; c: number | null }[]>())

// PGT-33, SQLT-51: frames that hold the current row and the default frame keep the argument's nullability
const holds = `select
  first_value(qty) over (order by id) as a,
  last_value(qty) over (order by id rows between unbounded preceding and unbounded following) as b,
  first_value(qty) over (order by id rows 2 preceding) as c,
  last_value(qty) over (order by id range between 1 preceding and 1 following exclude ties) as d,
  first_value(note) over (order by id) as e,
  first_value(qty) over () as f
from t` as const
const _pgHolds = await pg.query(holds)
expectType<typeof _pgHolds>(toBe<{ a: number; b: number; c: number; d: number; e: string | null; f: number }[]>())
const _liteHolds = await lite.query(holds)
expectType<typeof _liteHolds>(toBe<{ a: number; b: number; c: number; d: number; e: string | null; f: number }[]>())

// PGT-33, SQLT-51 (FN-31): a named window's frame is not followed, so such a call is nullable (sound)
const named =
	`select first_value(qty) over w as a, last_value(qty) over (w) as b from t window w as (order by id)` as const
const _pgNamed = await pg.query(named)
expectType<typeof _pgNamed>(toBe<{ a: number | null; b: number | null }[]>())

// PGT-33, SQLT-51: lag and aggregates are unchanged
const _agg = await pg.query(
	`select max(qty) over (order by id rows between 1 preceding and 1 preceding) as m, count(*) over (order by id rows between 1 following and 2 following) as n from t`,
)
expectType<typeof _agg>(toBe<{ m: number | null; n: string }[]>())

// PGT-33, SQLT-51: more bounds: an end before the current row is empty; one start bound up to the current row holds it
const more = `select
  first_value(qty) over (order by id rows between current row and 1 preceding) as a,
  first_value(qty) over (order by id rows between 1 preceding and 1 preceding) as b,
  last_value(qty) over (order by id rows unbounded preceding) as c,
  last_value(qty) over (order by id rows between 1 preceding and current row exclude no others) as d,
  first_value(qty) over (order by id rows between current row and 1 following exclude ties) as e
from t` as const
const _pgMore = await pg.query(more)
expectType<typeof _pgMore>(toBe<{ a: number | null; b: number | null; c: number; d: number; e: number }[]>())
const _liteMore = await lite.query(more)
expectType<typeof _liteMore>(toBe<{ a: number | null; b: number | null; c: number; d: number; e: number }[]>())

// SQLT-51 (FN-31): the named-window rule on SQLite, and `OVER (w ORDER BY …)` without a frame of its own
const _liteNamed = await lite.query(named)
expectType<typeof _liteNamed>(toBe<{ a: number | null; b: number | null }[]>())
const _pgExt = await pg.query(`select first_value(qty) over (w order by id) as a from t window w as (partition by qty)`)
expectType<typeof _pgExt>(toBe<{ a: number | null }[]>())
