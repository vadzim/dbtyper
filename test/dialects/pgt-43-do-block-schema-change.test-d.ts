// PGT-43: a DO block that is not of the PGT-42 shape and changes the schema is 1938 (a skip would leave a wrong
// schema); a DO block whose body only holds statements PGT-21 skips or data statements stays skipped.
import { sqlMigrations, type GetApplyError } from "../../src/core/sql-database.ts"
import type { DbtyperError } from "../../src/dbtyper-error.ts"
import { mockDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

type Code<E> = E extends DbtyperError<infer C, string> ? C : E

const m = sqlMigrations({ driver: mockDriver }).apply(
	`create type mood as enum ('sad', 'ok'); create table m (v mood not null)`,
)

// Check PGT-43
expectType<
	GetApplyError<
		typeof m,
		`do $$ begin if not exists (select 1 from information_schema.tables where table_name = 'x') then create table x (id int); end if; end $$;`
	>
>(
	toBe<
		DbtyperError<
			1938,
			"DO block changes the schema (CREATE TABLE); dbtyper cannot follow it. Run it with applyUntyped(sql, { effect }) and state its effect, or state the schema with declare(effect)"
		>
	>(),
)
expectType<Code<GetApplyError<typeof m, `do $$ begin execute 'alter table m rename to m2'; end $$;`>>>(toBe<1938>())
expectType<Code<GetApplyError<typeof m, `do $$ begin if true then alter table m add column n int; end if; end $$;`>>>(
	toBe<1938>(),
)
// river: renames and recreates a table in one block, over several lines, with a comment
expectType<
	GetApplyError<
		typeof m,
		`DO $body$
BEGIN
	-- a comment that says create table nothing
	ALTER TABLE m RENAME TO m_old;
	CREATE TABLE m (v text);
	DROP TABLE m_old;
END
$body$ LANGUAGE plpgsql;`
	>
>(
	toBe<
		DbtyperError<
			1938,
			"DO block changes the schema (CREATE TABLE, ALTER TABLE, DROP TABLE); dbtyper cannot follow it. Run it with applyUntyped(sql, { effect }) and state its effect, or state the schema with declare(effect)"
		>
	>(),
)
// skipped: statements PGT-21 skips, and data statements
expectType<
	GetApplyError<
		typeof m,
		`do $$ begin alter table m enable row level security; comment on table m is 'x'; create index m_i on m (v); grant select on m to app; alter table m add constraint m_c check (true); end $$;`
	>
>(toBe<null>())
expectType<GetApplyError<typeof m, `do $$ begin update m set v = 'ok'; end $$;`>>(toBe<null>())
expectType<GetApplyError<typeof m, `do $$ begin alter table m rename constraint m_c to m_d; end $$;`>>(toBe<null>())
expectType<Code<GetApplyError<typeof m, `do $$ begin alter table m rename column v to w; end $$;`>>>(toBe<1938>())
// a block of the PGT-42 shape is unwrapped, never 1938
const y = m.apply(`do $$ begin create table y (id int not null); exception when duplicate_object then null; end $$;`)
const _y = await y.database().query(`select id from y`)
expectType<typeof _y>(toBe<{ id: number }[]>())
