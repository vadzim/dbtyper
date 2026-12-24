// PGT-41 (PGT-16): a string literal is a boolean where PostgreSQL takes an untyped literal for one (comparisons, IN,
// IS [NOT] DISTINCT FROM, INSERT / UPDATE values, DEFAULT, CASE branches, coalesce), when it is a boolean spelling;
// any other text is 2515.
import { sqlMigrations, type GetApplyError, type GetQueryError } from "../../src/core/sql-database.ts"
import type { DbtyperError } from "../../src/dbtyper-error.ts"
import { mockDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

type Code<E> = E extends DbtyperError<infer C, string> ? C : E

const pg = sqlMigrations({ driver: mockDriver })
// Check PGT-41
const ddl =
	`create table f (id integer primary key, on_ boolean not null default 'true', off_ boolean default ' Off ', name text not null default '')` as const
expectType<GetApplyError<typeof pg, typeof ddl>>(toBe<null>())
const f = pg.apply(ddl).database()
const _where = await f.query(
	`select id from f where on_ = 'f' or on_ in ('t', 'n') or on_ not in ('YES') or on_ <> 'of' or off_ is distinct from 'false' or off_ is not distinct from 'on'`,
)
expectType<typeof _where>(toBe<{ id: number }[]>())
const _branches = await f.query(
	`select case when id > 1 then on_ else 'no' end as a, coalesce(off_, 'yes') as b from f`,
)
expectType<typeof _branches>(toBe<{ a: boolean; b: boolean }[]>())
const _ins = await f.query(`insert into f (id, on_) values (1, 'off'), (2, '0'), (3, 'tru')`)
expectType<typeof _ins>(toBe<[]>())
const _upd = await f.query(`update f set on_ = ' y '`)
expectType<typeof _upd>(toBe<[]>())
expectType<GetQueryError<typeof f, `select id from f where on_ = 'o'`>>(
	toBe<DbtyperError<2515, "'o' is not a boolean value; use true or false">>(),
)
expectType<Code<GetQueryError<typeof f, `select id from f where on_ in ('t', 'maybe')`>>>(toBe<2515>())
expectType<Code<GetQueryError<typeof f, `insert into f (id, on_) values (4, '')`>>>(toBe<2515>())
expectType<Code<GetQueryError<typeof f, `select coalesce(off_, 'x') as b from f`>>>(toBe<2515>())
expectType<Code<GetQueryError<typeof f, `select case when id > 1 then on_ else 'maybe' end as a from f`>>>(toBe<2515>())
expectType<Code<GetQueryError<typeof f, `update f set off_ = 'nah'`>>>(toBe<2515>())
expectType<Code<GetApplyError<typeof pg, `create table g (b boolean default 'nope')`>>>(toBe<2515>())
// a text column against a boolean stays 2500
expectType<Code<GetQueryError<typeof f, `select id from f where on_ = name`>>>(toBe<2500>())
