// #405: in SQLite big-integer mode a choice between INTEGER and REAL values (set operations, coalesce, ifnull, iif,
// two-argument max/min, CASE) hands the chosen value back unchanged, so it is `number | bigint`: node:sqlite with
// `setReadBigInts(true)` returns `0n` for `coalesce(r, 0)` and `1n` for `select i union select r`. Arithmetic with a
// REAL operand stays `number`; the default mode stays `number`.
import { sqlMigrations } from "../../src/core/sql-database.ts"
import { sqliteBigintDriver, sqliteDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

const schema = `create table s (i integer not null, r real not null, n numeric not null, ni integer, nr real)` as const
const big = sqlMigrations({ driver: sqliteBigintDriver }).apply(schema).database()
const plain = sqlMigrations({ driver: sqliteDriver }).apply(schema).database()

type Choice = number | bigint

// functions
const _coalesce = await big.query(`select coalesce(nr, 0) as a, ifnull(ni, 2.5) as b, coalesce(nr, i) as c from s`)
expectType<typeof _coalesce>(toBe<Array<{ a: Choice; b: Choice; c: Choice }>>())
const _iif = await big.query(`select iif(i > 0, i, r) as a, max(i, r) as b, min(r, 0) as c, max(r, nr) as d from s`)
expectType<typeof _iif>(toBe<Array<{ a: Choice; b: Choice; c: Choice; d: number | null }>>())
// a choice stays one with another integer, and with a REAL it is still a choice
const _nested = await big.query(`select coalesce(coalesce(nr, 0), i) as a, coalesce(nr, coalesce(ni, 1.5)) as b from s`)
expectType<typeof _nested>(toBe<Array<{ a: Choice; b: Choice }>>())
// one class gives its own type
const _same = await big.query(`select coalesce(ni, i) as a, coalesce(nr, r) as b from s`)
expectType<typeof _same>(toBe<Array<{ a: bigint; b: number }>>())

// CASE, searched and simple, either order, without ELSE
const _case = await big.query(
	`select case when i > 0 then i else r end as a, case when i > 0 then 2.5 else 0 end as b, case i when 1 then r end as c from s`,
)
expectType<typeof _case>(toBe<Array<{ a: Choice; b: Choice; c: number | null }>>())
const _case2 = await big.query(`select case i when 1 then r when 2 then i end as a from s`)
expectType<typeof _case2>(toBe<Array<{ a: Choice | null }>>())

// set operations and VALUES
const _union = await big.query(`select i as x from s union select r from s`)
expectType<typeof _union>(toBe<Array<{ x: Choice }>>())
const _inter = await big.query(`select 1 as x intersect select 1.0`)
expectType<typeof _inter>(toBe<Array<{ x: Choice }>>())
const _except = await big.query(`select nr as x from s except select ni from s`)
expectType<typeof _except>(toBe<Array<{ x: Choice | null }>>())
const _values = await big.query(`with v(x) as (values (1), (2.5)) select x from v`)
expectType<typeof _values>(toBe<Array<{ x: Choice }>>())

// arithmetic: REAL with an operand stays number; a choice with an integer may be an integer
const _arith = await big.query(`select i + r as a, coalesce(nr, 0) + 1 as b, coalesce(nr, 0) * 1.5 as c from s`)
expectType<typeof _arith>(toBe<Array<{ a: number; b: Choice; c: number }>>())
// sum over chosen values: all-integer input sums to an integer
const _sum = await big.query(`select sum(coalesce(nr, 0)) as a from s`)
expectType<typeof _sum>(toBe<Array<{ a: Choice | null }>>())
// NUMERIC keeps its own type in a set operation
const _num = await big.query(`select n as x from s union select r from s`)
expectType<typeof _num>(toBe<Array<{ x: number | string | bigint }>>())

// default mode: every choice is a number
const _plain = await plain.query(
	`select coalesce(nr, 0) as a, case when i > 0 then i else r end as b, max(i, r) as c from s union select i, r, i from s`,
)
expectType<typeof _plain>(toBe<Array<{ a: number; b: number; c: number }>>())
