// PGT-49 (spec PR #42, #296): partitioned tables. Check PGT-49 of verification/postgres.md, line by line.
import { sqlMigrations, type GetApplyError } from "../../src/core/sql-database.ts"
import { mockDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

type Code<E> = E extends { __sql_parser_error_code__: infer C } ? C : E

const base = sqlMigrations({ driver: mockDriver }).apply(
	`create table ev (id bigint not null, at timestamptz not null, kind text) partition by range (at);
	 create table ev_2026 partition of ev for values from ('2026-01-01') to ('2027-01-01');
	 create table ev_rest partition of ev default;`,
)
const db = base.apply(`alter table ev add column note text;`).database()

// the partitions have the parent's columns, the parent is queryable
const _p = await base.database().query(`select * from ev_2026`)
expectType<typeof _p>(toBe<Array<{ id: string; at: Date; kind: string | null }>>())
const _q = await base.database().query(`select * from ev`)
expectType<typeof _q>(toBe<Array<{ id: string; at: Date; kind: string | null }>>())

// a later ALTER TABLE of the parent reaches every partition
const _n = await db.query(`select note from ev_rest`)
expectType<typeof _n>(toBe<Array<{ note: string | null }>>())
const _n2 = await db.query(`select note from ev_2026`)
expectType<typeof _n2>(toBe<Array<{ note: string | null }>>())

type Apply<S extends string> = Code<GetApplyError<typeof base, S>>
expectType<Apply<`create table x (a int) partition by list (ghost);`>>(toBe<2300>())
expectType<Apply<`create table x partition of ghost default;`>>(toBe<2200>())
// 3217: the inherited columns of a partition
expectType<Apply<`alter table ev_2026 add column extra text;`>>(toBe<3217>())
expectType<Apply<`alter table ev_2026 drop column kind;`>>(toBe<3217>())
expectType<Apply<`alter table ev_2026 alter column id type integer;`>>(toBe<3217>())
expectType<Apply<`alter table ev_2026 rename column kind to k;`>>(toBe<3217>())
expectType<Apply<`alter table ev_2026 alter column at drop not null;`>>(toBe<3217>())
// 3218: the partition key
expectType<Apply<`alter table ev drop column at;`>>(toBe<3218>())
expectType<Apply<`alter table ev alter column at type timestamp;`>>(toBe<3218>())
expectType<Apply<`alter table ev alter column at set data type timestamp;`>>(toBe<3218>())
// a column that is not the key is fine, and so are SET DEFAULT and a nullable parent column's DROP NOT NULL
expectType<Apply<`alter table ev_2026 alter column kind set default 'x';`>>(toBe<null>())
expectType<Apply<`alter table ev_2026 alter column kind drop not null;`>>(toBe<null>())

// SET NOT NULL changes only the partition
const dbNn = base.apply(`alter table ev_2026 alter column kind set not null;`).database()
const _k = await dbNn.query(`select kind from ev_2026`)
expectType<typeof _k>(toBe<Array<{ kind: string }>>())
const _k2 = await dbNn.query(`select kind from ev`)
expectType<typeof _k2>(toBe<Array<{ kind: string | null }>>())

// the list may add NOT NULL and DEFAULT (`id WITH OPTIONS NOT NULL`, `id NOT NULL`); a missing column is 2300
const dbList = base.apply(
	`create table ev_a partition of ev (kind with options not null, id default 7, constraint c check (id > 0)) for values from ('2027-01-01') to ('2028-01-01');`,
)
const _a = await dbList.database().query(`select kind from ev_a`)
expectType<typeof _a>(toBe<Array<{ kind: string }>>())
const _ins = await dbList.database().query(`insert into ev_a (at, kind) values (now(), 'x') returning id`)
expectType<typeof _ins>(toBe<Array<{ id: string }>>())
expectType<Apply<`create table ev_b partition of ev (ghost not null) default;`>>(toBe<2300>())

// HASH and LIST bounds, IF NOT EXISTS, sub-partitioning, a key expression and an operator class
const hash = sqlMigrations({ driver: mockDriver }).apply(
	`create table h (id integer not null, name text) partition by hash (id);
	 create table h0 partition of h for values with (modulus 2, remainder 0);
	 create table if not exists h1 partition of h for values with (modulus 2, remainder 1) partition by list (lower(name));
	 create table h1a partition of h1 for values in ('a', 'b');
	 create table k (a text, b int) partition by range ((b + 1), a text_pattern_ops);
	 create table k1 partition of k for values from (minvalue, 'a') to (maxvalue, 'z');`,
)
const _h = await hash.database().query(`select id, name from h1a`)
expectType<typeof _h>(toBe<Array<{ id: number; name: string | null }>>())
// ... and the change reaches the sub-partitions
const hash2 = hash.apply(`alter table h add column extra int;`)
const _h2 = await hash2.database().query(`select extra from h1a`)
expectType<typeof _h2>(toBe<Array<{ extra: number | null }>>())
type HashApply<S extends string> = Code<GetApplyError<typeof hash, S>>
expectType<HashApply<`alter table h1a drop column id;`>>(toBe<3217>())
expectType<HashApply<`alter table h drop column id;`>>(toBe<3218>())
expectType<HashApply<`alter table h1 drop column name;`>>(toBe<3217>())

// ATTACH / DETACH PARTITION change no type; a detached table is no longer a partition
const detached = base.apply(`alter table ev detach partition ev_2026; alter table ev add column z int;`)
const _d = await detached.database().query(`select * from ev_2026`)
expectType<typeof _d>(toBe<Array<{ id: string; at: Date; kind: string | null }>>())
const _d2 = await detached.database().query(`select z from ev`)
expectType<typeof _d2>(toBe<Array<{ z: number | null }>>())
const _attached = detached.apply(
	`alter table ev attach partition ev_2026 for values from ('2026-01-01') to ('2027-01-01'); alter table ev detach partition ev_rest concurrently;`,
)
expectType<Code<GetApplyError<typeof _attached, `alter table ev_2026 drop column kind;`>>>(toBe<3217>())
expectType<Code<GetApplyError<typeof _attached, `alter table ev detach partition ghost;`>>>(toBe<2200>())
expectType<Code<GetApplyError<typeof _attached, `alter table ev attach partition ghost default;`>>>(toBe<2200>())

// PGT-49 review fix: RENAME COLUMN of a key column renames the key (3218 under the new name), in the sub-partition keys too
const renamed = base.apply(`alter table ev rename column at to at2;`)
const _r = await renamed.database().query(`select at2 from ev_2026`)
expectType<typeof _r>(toBe<Array<{ at2: Date }>>())
const _r2 = await renamed.database().query(`select at2, kind from ev_rest`)
expectType<typeof _r2>(toBe<Array<{ at2: Date; kind: string | null }>>())
type RenamedApply<S extends string> = Code<GetApplyError<typeof renamed, S>>
expectType<RenamedApply<`alter table ev alter column at2 type date;`>>(toBe<3218>())
expectType<RenamedApply<`alter table ev drop column at2;`>>(toBe<3218>())
expectType<RenamedApply<`alter table ev drop column kind;`>>(toBe<null>())
const _hashRenamed = hash.apply(`alter table h rename column name to nm;`)
type HashRenamedApply<S extends string> = Code<GetApplyError<typeof _hashRenamed, S>>
expectType<HashRenamedApply<`alter table h drop column nm;`>>(toBe<null>())
expectType<HashRenamedApply<`alter table h1 drop column nm;`>>(toBe<3217>())
expectType<HashRenamedApply<`alter table h rename column id to id2; alter table h drop column id2;`>>(toBe<3218>())
