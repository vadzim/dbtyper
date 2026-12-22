// PGT-50 (spec PR #42, #296): storage options change no type. Check PGT-50 of verification/postgres.md.
import { sqlMigrations, type GetApplyError } from "../../src/core/sql-database.ts"
import { mockDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe, type Matches } from "../test-utils/type-test-utils.ts"

type Code<E> = E extends { __sql_parser_error_code__: infer C } ? C : E

const db = sqlMigrations({ driver: mockDriver })
	.apply(
		`create table s (id integer not null) with (fillfactor = 70) tablespace fast;
		 alter table s set (autovacuum_enabled = false), reset (fillfactor);
		 alter table s set tablespace slow;
		 alter table s add column note text, set (fillfactor = 50, parallel_workers = 2);
		 create table s2 (id integer) with (autovacuum_enabled) without oids;
		 create table s3 (id integer) partition by list (id) with (fillfactor = 70) tablespace fast;
		 create table s3a partition of s3 for values in (1) with (fillfactor = 60) tablespace fast;
		 create table s3b partition of s3 default tablespace fast;`,
	)
	.database()
const _s = await db.query(`select * from s`)
expectType<typeof _s>(toBe<Array<{ id: number; note: string | null }>>())
const _s2 = await db.query(`select * from s2`)
expectType<typeof _s2>(toBe<Array<{ id: number | null }>>())
const _s3 = await db.query(`select * from s3b`)
expectType<typeof _s3>(toBe<Array<{ id: number | null }>>())

// column-level options stay errors (SCHEMA-23)
const _base = sqlMigrations({ driver: mockDriver }).apply(`create table s (id integer not null);`)
type Apply<S extends string> = Code<GetApplyError<typeof _base, S>>
expectType<Matches<Apply<`alter table s alter column id set statistics 100;`>, null>>(toBe<false>())
expectType<Apply<`alter table s set (fillfactor = 70);`>>(toBe<null>())

const _chain = sqlMigrations({ driver: mockDriver }).apply(`create table s (id integer not null);`)
// PGT-50 review fix: malformed storage syntax is a syntax error (4101 Expected name), as PostgreSQL rejects it
type MalformedApply<S extends string> = Code<GetApplyError<typeof _chain, S>>
expectType<MalformedApply<`create table s9 (id int) with ();`>>(toBe<4101>())
expectType<MalformedApply<`create table s9 (id int) partition by list (id) with ();`>>(toBe<4101>())
expectType<MalformedApply<`alter table s reset ();`>>(toBe<4101>())
expectType<MalformedApply<`alter table s set ();`>>(toBe<4101>())
expectType<MalformedApply<`alter table s set tablespace;`>>(toBe<4101>())
expectType<MalformedApply<`alter table s set (fillfactor = 10);`>>(toBe<null>())
