// #411 (CORE-21): a choice (coalesce, ifnull, iif, two-argument max/min, CASE, a set operation) between a
// NUMERIC-affinity value and a REAL one hands the chosen value back unchanged, so it has NUMERIC's type: it may hold
// text, and in big-integer mode node:sqlite returns `5n` for `ifnull(n, r)` with n = 5 (SQLT-7). Arithmetic with a
// REAL operand stays `number` (SQLT-35).
import { sqlMigrations } from "../../src/core/sql-database.ts"
import { sqliteBigintDriver, sqliteDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

const schema = `create table s (n numeric not null, r real not null, i integer not null, nr real, nn numeric)` as const
const big = sqlMigrations({ driver: sqliteBigintDriver }).apply(schema).database()
const plain = sqlMigrations({ driver: sqliteDriver }).apply(schema).database()

type Num = number | string
type BigNum = number | bigint | string

// functions, both argument orders
const _fn = await plain.query(
	`select ifnull(n, r) as a, iif(1, n, r) as b, coalesce(nr, n) as c, max(n, r) as d, min(r, n) as e from s`,
)
expectType<typeof _fn>(toBe<Array<{ a: Num; b: Num; c: Num; d: Num; e: Num }>>())
const _fnBig = await big.query(
	`select ifnull(n, r) as a, iif(1, n, r) as b, coalesce(nr, n) as c, max(n, r) as d, min(r, n) as e from s`,
)
expectType<typeof _fnBig>(toBe<Array<{ a: BigNum; b: BigNum; c: BigNum; d: BigNum; e: BigNum }>>())
// with a REAL literal, a nullable NUMERIC, and a chosen "integer or real"
const _more = await plain.query(`select coalesce(nn, 1.5) as a, coalesce(nn, coalesce(nr, i)) as b from s`)
expectType<typeof _more>(toBe<Array<{ a: Num; b: Num }>>())
// NUMERIC with INTEGER
const _other = await plain.query(`select coalesce(nn, i) as a from s`)
expectType<typeof _other>(toBe<Array<{ a: Num }>>())

// CASE and set operations (the same rule)
const _case = await plain.query(
	`select case when i > 0 then n else r end as a, case i when 1 then r else n end as b from s`,
)
expectType<typeof _case>(toBe<Array<{ a: Num; b: Num }>>())
const _union = await big.query(`select r as x from s union select n from s`)
expectType<typeof _union>(toBe<Array<{ x: BigNum }>>())

// arithmetic stays REAL
const _arith = await plain.query(`select n + r as a, ifnull(nr, 0.5) * 2 as b from s`)
expectType<typeof _arith>(toBe<Array<{ a: number; b: number }>>())
