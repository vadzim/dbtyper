// #243: PostgreSQL assignment coercions. A uuid, date/time or enum value goes into a text / varchar column (PostgreSQL's
// I/O conversion casts to string types are assignment casts), in INSERT VALUES, INSERT … SELECT, UPDATE SET and a
// column DEFAULT; numbers and booleans into text stay 2507 / 2508 (Check DML-9);
// a string literal of an INSERT … SELECT list goes into an enum column like a VALUES literal does (PGT-14, PGT-16).
// SQLite keeps its storage-class check (SQLT-43); other mismatches stay 2507 / 2508 (DML-16).
import { sqlMigrations, type GetApplyError, type GetQueryError } from "../../src/core/sql-database.ts"
import type { DbtyperError } from "../../src/dbtyper-error.ts"
import { mockDriver, sqliteMockDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

type Code<E> = E extends DbtyperError<infer C, string> ? C : E

const _chain = sqlMigrations({ driver: mockDriver })
	.apply(`create table t (id int primary key);`)
	.apply(`create table u (id int primary key, note text, at text, n int);`)
	.apply(`create type mood as enum ('x', 'y');`)
	.apply(`create table m (id serial primary key, kind mood not null);`)
	.apply(`create table s (id serial primary key, secret varchar not null default gen_random_uuid());`)
	.apply(`create table s2 (id serial primary key, made text default now(), day text default current_date);`)
const _db = _chain.database()

type Err<S extends string> = Code<GetQueryError<typeof _db, S>>

// INSERT … SELECT (2508 before)
expectType<Err<`insert into u (id, note) select id, gen_random_uuid() from t`>>(toBe<null>())
expectType<Err<`insert into u (id, at) select id, now() from t`>>(toBe<null>())
expectType<Err<`insert into m (kind) select 'x' from t`>>(toBe<null>())
expectType<Err<`insert into m (kind) select 'y' as k from t where id > 0`>>(toBe<null>())
// INSERT VALUES and UPDATE SET
expectType<Err<`insert into u (id, note) values (1, gen_random_uuid())`>>(toBe<null>())
expectType<Err<`update u set at = now(), note = gen_random_uuid() where id = 1`>>(toBe<null>())
expectType<Err<`insert into u (id, note) select m.id, m.kind from m`>>(toBe<null>())
expectType<Err<`insert into m (kind) values ('x')`>>(toBe<null>())

// still errors: not into text, a literal that is not a label, a text value into an enum
expectType<Err<`insert into u (id, n) select id, gen_random_uuid() from t`>>(toBe<2508>())
expectType<Err<`insert into u (id, note) select id, id + 1 from t`>>(toBe<2508>())
expectType<Err<`update u set note = id where id = 1`>>(toBe<2507>())
expectType<Err<`insert into u (id, n) values (1, now())`>>(toBe<2507>())
expectType<Err<`insert into m (kind) select 'z' from t`>>(toBe<2511>())
expectType<Err<`insert into m (kind) select note from u`>>(toBe<2508>())
expectType<Code<GetApplyError<typeof _chain, `create table s3 (id int primary key, n int default now());`>>>(
	toBe<2507>(),
)

// SQLite: the storage-class check stays (SQLT-43)
const _lite = sqlMigrations({ driver: sqliteMockDriver })
	.apply(`create table t (id integer primary key not null, note text, n integer);`)
	.database()
expectType<Code<GetQueryError<typeof _lite, `insert into t (id, note) select id, id + 1 from t`>>>(toBe<2508>())
