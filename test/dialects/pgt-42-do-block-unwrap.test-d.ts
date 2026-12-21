// PGT-42: a DO block of the idempotent shape `BEGIN <statements> EXCEPTION WHEN duplicate_object THEN null; END` is
// unwrapped: its statements are applied as at the top level; a duplicate type or label makes the block change nothing.
// PGT-21: any other DO block without schema DDL stays skipped.
import { sqlMigrations, type GetApplyError, type GetQueryError } from "../../src/core/sql-database.ts"
import type { DbtyperError } from "../../src/dbtyper-error.ts"
import { mockDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

type Code<E> = E extends DbtyperError<infer C, string> ? C : E

const pg = sqlMigrations({ driver: mockDriver })
const moodBlock = `do $$ begin create type mood as enum ('sad', 'ok'); exception when duplicate_object then null; end $$;`
const m1 = pg.apply(moodBlock).apply(`create table m (v mood not null)`)

// Check PGT-42: the enum is created
const _v = await m1.database().query(`select v from m`)
expectType<typeof _v>(toBe<{ v: "sad" | "ok" }[]>())
// the same block again: no error, labels unchanged
const m2 = m1.apply(moodBlock)
const _v2 = await m2.database().query(`select v from m`)
expectType<typeof _v2>(toBe<{ v: "sad" | "ok" }[]>())

// drizzle-kit's layout over several lines, another tag, upper case: a duplicate type rolls the whole block back
const drizzle = `DO $x$ BEGIN
 CREATE TYPE a2 AS ENUM ('x');
 CREATE TYPE mood AS ENUM ('z');
EXCEPTION
 WHEN duplicate_object THEN null;
END $x$;` as const
expectType<GetApplyError<typeof m1, typeof drizzle>>(toBe<null>())
const _m3 = m1.apply(drizzle).apply(`create table t2 (c a2)`)
// a2 was never created: it is not an enum, so the column has no TypeScript type (PGT-15)
expectType<Code<GetQueryError<ReturnType<typeof _m3.database>, `select c from t2`>>>(toBe<3506>())

// any other error is reported as for the statement outside the block
expectType<
	GetApplyError<
		typeof m1,
		`do $$ begin alter table m add constraint m_fk foreign key (v) references ghost (v); exception when duplicate_object then null; end $$;`
	>
>(toBe<DbtyperError<2200, "Unknown table ghost in REFERENCES">>())
expectType<
	GetApplyError<
		typeof m1,
		`do $$ begin insert into m (v) values ('happy'); exception when duplicate_object then null; end $$;`
	>
>(toBe<DbtyperError<2511, "'happy' is not a value of enum mood">>())

// statements PGT-21 skips stay skipped inside the block; the rest is applied
const m4 = m1.apply(
	`do $$ begin create index m_v on m (v); comment on table m is 'x'; create type tone as enum ('lo'); exception when duplicate_object then null; end $$;`,
)
const m5 = m4.apply(`create table tt (t tone not null)`)
const _t = await m5.database().query(`select t from tt`)
expectType<typeof _t>(toBe<{ t: "lo" }[]>())

// a foreign key added in the shape (drizzle-kit), with LANGUAGE plpgsql after the body
const fk = pg
	.apply(`create table u (id integer primary key); create table p (id integer primary key, u_id integer)`)
	.apply(
		`DO $$ BEGIN ALTER TABLE p ADD CONSTRAINT p_u_fk FOREIGN KEY (u_id) REFERENCES u(id) ON DELETE cascade; EXCEPTION WHEN duplicate_object THEN null; END $$ LANGUAGE plpgsql;`,
	)
const _p = await fk.database().query(`select u_id from p`)
expectType<typeof _p>(toBe<{ u_id: number | null }[]>())

// a CREATE TABLE in the shape is applied
const y = pg.apply(`do $$ begin create table y (id int not null); exception when duplicate_object then null; end $$;`)
const _y = await y.database().query(`select id from y`)
expectType<typeof _y>(toBe<{ id: number }[]>())

// PGT-21: a DO block of another shape without DDL stays skipped
expectType<GetApplyError<typeof pg, `do $$ begin perform 1; end $$;`>>(toBe<null>())

// any case, and an `exception` inside the statements does not hide the handler
const _mixed = pg.apply(
	`do $$ bEgIn create table z (note text default 'exception'); ExCePtIoN wHeN duplicate_object tHeN NULL; EnD; $$;`,
)
const _z = await _mixed.database().query(`select note from z`)
expectType<typeof _z>(toBe<{ note: string | null }[]>())
