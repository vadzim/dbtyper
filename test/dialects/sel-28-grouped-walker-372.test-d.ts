// #372: the grouped rules (SEL-28) and the aggregate test walk every AST kind with one generic walker, so `row(…)`,
// `= any (…)`, a window call's OVER clause and a non-aggregate call's arguments are searched like every other node.
import { sqlMigrations, type GetQueryError } from "../../src/core/sql-database.ts"
import type { DbtyperError } from "../../src/dbtyper-error.ts"
import { postgresSqlDriver } from "../../src/postgres/index.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

type Code<E> = E extends DbtyperError<infer C, string> ? C : E

const db = sqlMigrations({ driver: postgresSqlDriver({ sql: undefined as never }) })
	.apply(`create table t (id integer primary key, k integer not null, j integer not null, a integer, xs integer[]);`)
	.database()

// SEL-28: a GROUP BY key inside `row(…)` and `= any (…)` is valid (it got 3403)
const _r1 = await db.query(`select (k, j) = (1, 2) as m from t group by k, j`)
expectType<typeof _r1>(toBe<{ m: boolean }[]>())
const _r2 = await db.query(`select k = any(array[j, 1]) as m from t group by k, j`)
expectType<typeof _r2>(toBe<{ m: boolean }[]>())
const _r3 = await db.query(`select k = any(select a from t) as m from t group by k`)
expectType<(typeof _r3)[number]>(toBe<{ m: boolean | null }>())
// SEL-28: an ungrouped column inside them is still 3403
expectType<Code<GetQueryError<typeof db, `select (k, a) = (1, 2) as m from t group by k`>>>(toBe<3403>())
expectType<Code<GetQueryError<typeof db, `select a = any(array[k]) as m from t group by k`>>>(toBe<3403>())
expectType<Code<GetQueryError<typeof db, `select t.* , count(*) as c from t group by k`>>>(toBe<3403>())

// SEL-28: an aggregate inside a non-aggregate call or a window's OVER clause makes the SELECT grouped
expectType<Code<GetQueryError<typeof db, `select coalesce(sum(a), 0) as s, k from t`>>>(toBe<3403>())
expectType<Code<GetQueryError<typeof db, `select rank() over (order by count(*)) as r, k from t`>>>(toBe<3403>())
expectType<Code<GetQueryError<typeof db, `select (count(*), 1) = (1, 1) as m, k from t`>>>(toBe<3403>())
const _r4 = await db.query(`select sum(count(*)) over () as s from t`)
expectType<(typeof _r4)[number]["s"]>(toBe<string | null>())

// #310: an aggregate inside `= any (array[…])` or a non-aggregate call in WHERE is still an aggregate in WHERE
expectType<Code<GetQueryError<typeof db, `select k from t where k = any(array[max(a)])`>>>(toBe<3420>())
expectType<Code<GetQueryError<typeof db, `select k from t where coalesce(sum(a), 0) > 0`>>>(toBe<3420>())
