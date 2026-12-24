// PGT-73 (#458): CREATE TABLE … INHERITS gives the parents' columns first, in list order, then the child's own.
import { sqlMigrations, type GetApplyError, type GetQueryError } from "../../src/core/sql-database.ts"
import type { DbtyperError } from "../../src/dbtyper-error.ts"
import { mockDriver, sqliteMockDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

type Code<E> = E extends { __sql_parser_error_code__: infer C } ? C : E

const base = sqlMigrations({ driver: mockDriver }).apply(
	`create schema arch;
	 create table events (id integer not null, at timestamptz not null);
	 create table arch.tagged (tag text not null default 'x', id integer);
	 create table base (id bigint primary key, at timestamptz not null default now());
	 create table events_archive (note text) inherits (events);
	 create table both_parents (extra int) inherits (events, arch.tagged);
	 create table ev (kind text, id bigint) inherits (base);`,
)
const db = base.database()

// one parent: the IMP-17 fixture of #458
const _one = await db.query(`select * from events_archive`)
expectType<typeof _one>(toBe<Array<{ id: number; at: Date; note: string | null }>>())

// two parents, one schema-qualified: `id` is merged once, at the first parent's place, NOT NULL from `events`
const _two = await db.query(`select * from both_parents`)
expectType<typeof _two>(toBe<Array<{ id: number; at: Date; tag: string; extra: number | null }>>())
await db.query(`insert into both_parents (id, at) values (1, now())`) // `tag` keeps its default

// a parent and the child: `id` is the parent's, NOT NULL; the primary key does not carry over, nor any default
const _ev = await db.query(`select * from ev`)
expectType<typeof _ev>(toBe<Array<{ id: string; at: Date; kind: string | null }>>())
await db.query(`insert into ev (id, kind) values (1, 'x')`) // `at` keeps its default
expectType<GetQueryError<typeof db, `insert into ev (kind) values ('x')`>>(
	toBe<DbtyperError<3300, "Missing NOT NULL column id in INSERT">>(),
)

type Apply<S extends string> = Code<GetApplyError<typeof base, S>>
expectType<Apply<`create table x (a int) inherits (ghost);`>>(toBe<2200>())
expectType<Apply<`create table x (a int) inherits (events, arch.ghost);`>>(toBe<2200>())
expectType<GetApplyError<typeof base, `create table bad (id text) inherits (base);`>>(
	toBe<DbtyperError<3219, "CREATE TABLE bad: inherited column id has type bigint in base and text in bad">>(),
)
expectType<Apply<`create table bad (n int) inherits (base, events);`>>(toBe<3219>())

// SQLite has no INHERITS
const _lite = sqlMigrations({ driver: sqliteMockDriver }).apply(`create table t (id integer primary key);`)
expectType<Code<GetApplyError<typeof _lite, `create table c (a text) inherits (t);`>>>(toBe<1900>())
