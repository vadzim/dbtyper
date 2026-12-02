// #291, PGT-30: PostgreSQL casts `timestamp` to `timestamptz` (and `date` to `timestamp`) implicitly, so
// `timestamptz - timestamp` (`now() - prisma_datetime_col`), `timestamp - date` and `date - timestamp` are intervals.
import { sqlMigrations, type GetQueryError } from "../../src/core/sql-database.ts"
import type { DbtyperError } from "../../src/dbtyper-error.ts"
import { postgresSqlDriver } from "../../src/postgres/index.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

type Code<E> = E extends DbtyperError<infer C, string> ? C : E

const db = sqlMigrations({ driver: postgresSqlDriver({ sql: undefined as never }) })
	.apply(
		`create table c (id integer primary key, ts timestamp not null, ts3 timestamp(3) not null, tz timestamptz not null, d date);`,
	)
	.database()

const _r1 = await db.query(
	`select now() - tz as a, ts - ts3 as b, now() - ts as c, now() - ts3 as e, ts - tz as f, d - ts as g, ts - d as h from c`,
)
expectType<typeof _r1>(
	toBe<{ a: string; b: string; c: string; e: string; f: string; g: string | null; h: string | null }[]>(),
)
const _r2 = await db.query(`select id from c where tz < ts and now() > ts3 and d < tz`)
expectType<typeof _r2>(toBe<{ id: number }[]>())
// PGT-30: adding two timestamps stays an error
expectType<Code<GetQueryError<typeof db, `select now() + ts as a from c`>>>(toBe<2501>())
