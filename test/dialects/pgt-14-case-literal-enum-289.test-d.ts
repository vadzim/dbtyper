// #289, PGT-14: a CASE whose branches are untyped string literals and an enum takes the enum type (PostgreSQL
// resolves the literals to the other branch's type), so `SET enum_col = CASE … THEN 'label' ELSE enum_col END` is
// valid; each literal must be a label of the enum (2511).
import { sqlMigrations, type GetQueryError } from "../../src/core/sql-database.ts"
import type { DbtyperError } from "../../src/dbtyper-error.ts"
import { postgresSqlDriver } from "../../src/postgres/index.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

type Code<E> = E extends DbtyperError<infer C, string> ? C : E

const db = sqlMigrations({ driver: postgresSqlDriver({ sql: undefined as never }) })
	.apply(`create type st as enum ('draft', 'scheduled');`)
	.apply(`create table c (id integer primary key, status st not null, send_at timestamptz, t text);`)
	.database()
type Db = typeof db

const _u = await db.query(
	`update c set status = case when status = 'scheduled' and send_at is null then 'draft' else status end where id = 1`,
)
expectType<typeof _u>(toBe<[]>())
const _r1 = await db.query(
	`select case when id = 1 then 'draft' else status end as a, case when id = 1 then status else 'draft' end as b, case id when 1 then 'draft' when 2 then 'scheduled' else status end as d from c`,
)
expectType<typeof _r1>(toBe<{ a: "draft" | "scheduled"; b: "draft" | "scheduled"; d: "draft" | "scheduled" }[]>())
// literals alone stay text
const _r2 = await db.query(`select case when id = 1 then 'x' else 'y' end as u from c`)
expectType<typeof _r2>(toBe<{ u: string }[]>())

// PGT-14: a literal that is no label, in any branch
expectType<Code<GetQueryError<Db, `select case when id = 1 then 'nope' else status end as s from c`>>>(toBe<2511>())
expectType<Code<GetQueryError<Db, `select case when id = 1 then status else 'nope' end as s from c`>>>(toBe<2511>())
type _Bad = GetQueryError<Db, `select case when id = 1 then 'draft' when id = 2 then 'bad' else status end as s from c`>
expectType<Code<_Bad>>(toBe<2511>())
type _Set = GetQueryError<Db, `update c set status = case when id = 1 then 'nope' else status end`>
expectType<Code<_Set>>(toBe<2511>())
// a text column next to an enum is still 2502
expectType<Code<GetQueryError<Db, `select case when id = 1 then t else status end as s from c`>>>(toBe<2502>())
