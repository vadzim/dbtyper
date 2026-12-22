// #407 (SQLT-46, SQLT-85): Check tests written before the feature (METHOD 6.5); skipped until #407 is built. When
// built, rename this file to *.test-d.ts. SQLT-46: `trunc` next to ceil / floor (REAL). SQLT-85: SQLite bit operators.
import { sqlMigrations, type GetQueryError } from "../../src/core/sql-database.ts"
import { sqliteBigintDriver, sqliteDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

type Code<E> = E extends { __sql_parser_error_code__: infer C } ? C : E

const db = sqlMigrations({ driver: sqliteDriver })
	.apply(`create table users (id integer primary key, name text, score real);`)
	.database()

// Check SQLT-85: `select id << 2 as a, id & 1 as b, ~id as c, trunc(1.5) as d from users` (`id integer primary key`)
// → `{ a: number; b: number; c: number; d: number }[]`
const _bits = await db.query(`select id << 2 as a, id & 1 as b, ~id as c, trunc(1.5) as d from users`)
expectType<typeof _bits>(toBe<{ a: number; b: number; c: number; d: number }[]>())

// Check SQLT-85: `select name << 1 from users` (`name text`) → `dbtyper:2501`
expectType<Code<GetQueryError<typeof db, `select name << 1 from users`>>>(toBe<2501>())

// SQLT-85 (product text): `|` and `>>`, a REAL operand, TEXT on the right side and `~` of TEXT, nullable per CORE-2
const _more = await db.query(`select id | 3 as a, id >> 1 as b, score & 1 as c, name is null as d from users`)
expectType<typeof _more>(toBe<{ a: number; b: number; c: number | null; d: number }[]>())
expectType<Code<GetQueryError<typeof db, `select id & name from users`>>>(toBe<2501>())
expectType<Code<GetQueryError<typeof db, `select ~name from users`>>>(toBe<2501>())
expectType<Code<GetQueryError<typeof db, `select id | X'01' from users`>>>(toBe<2501>())

// SQLT-85 (product text): nullable per CORE-2, a nullable operand makes the result nullable
const _nullable = await db.query(`select score << 1 as a, ~score as b from users`)
expectType<typeof _nullable>(toBe<{ a: number | null; b: number | null }[]>())

// SQLT-46 (a464e53): ceil / floor / trunc → INTEGER for an INTEGER argument, else REAL; nullable per CORE-2
const _trunc = await db.query(`select trunc(score) as a, ceil(score) as b, floor(score) as c from users`)
expectType<typeof _trunc>(toBe<{ a: number | null; b: number | null; c: number | null }[]>())

// Check SQLT-46: `select ceil(id) as a, floor(score) as b, trunc(id) as c from t` (`id integer primary key`,
// `score real`) → `{ a: number; b: number | null; c: number }[]`, and in big-integer mode `a` and `c` are `bigint`
const _int = await db.query(`select ceil(id) as a, floor(score) as b, trunc(id) as c from users`)
expectType<typeof _int>(toBe<{ a: number; b: number | null; c: number }[]>())
const big = sqlMigrations({ driver: sqliteBigintDriver })
	.apply(`create table users (id integer primary key, name text, score real);`)
	.database()
const _big = await big.query(`select ceil(id) as a, floor(score) as b, trunc(id) as c from users`)
expectType<typeof _big>(toBe<{ a: bigint; b: number | null; c: bigint }[]>())
