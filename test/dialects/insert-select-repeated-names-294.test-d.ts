// #294: INSERT … SELECT matches the SELECT by position (DML-7), so two items with the same output name (two unaliased
// `unnest(…)`, the bulk-insert idiom; two columns of the same name) are each checked against their own column.
import { sqlMigrations, type GetQueryError } from "../../src/core/sql-database.ts"
import type { DbtyperError } from "../../src/dbtyper-error.ts"
import { postgresSqlDriver } from "../../src/postgres/index.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

type Code<E> = E extends DbtyperError<infer C, string> ? C : E

const _db = sqlMigrations({ driver: postgresSqlDriver({ sql: undefined as never }) })
	.apply(
		`create table cfg (tenant_id integer not null, slot_type text not null, max_units integer not null, primary key (tenant_id, slot_type));
		 create table a (id integer primary key, name text not null);
		 create table b (id integer primary key, name integer not null);`,
	)
	.database()

expectType<
	GetQueryError<
		typeof _db,
		`insert into cfg (tenant_id, slot_type, max_units) select 1, unnest(:s::text[]), unnest(:m::int[])`,
		{ s: string[]; m: number[] }
	>
>(toBe<null>())
expectType<
	GetQueryError<
		typeof _db,
		`insert into cfg (slot_type, tenant_id, max_units) select a.name, a.id, b.name from a join b on b.id = a.id`
	>
>(toBe<null>())
expectType<
	GetQueryError<
		typeof _db,
		`insert into cfg select 1, unnest(:s::text[]), unnest(:m::int[]) union all select 2, 'x', 3`,
		{ s: string[]; m: number[] }
	>
>(toBe<null>())

// a wrong type is still reported at its own column
expectType<
	Code<
		GetQueryError<
			typeof _db,
			`insert into cfg (tenant_id, slot_type, max_units) select 1, unnest(:s::int[]), unnest(:m::int[])`,
			{ s: string[]; m: number[] }
		>
	>
>(toBe<2508>())
expectType<
	Code<
		GetQueryError<
			typeof _db,
			`insert into cfg (tenant_id, max_units, slot_type) select a.id, b.name, b.name from a join b on b.id = a.id`
		>
	>
>(toBe<2508>())
