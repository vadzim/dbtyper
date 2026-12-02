// #245: ALTER TABLE … RENAME CONSTRAINT renames the constraint fact (PGT-25: `ON CONFLICT ON CONSTRAINT` sees the new
// name); ALTER CONSTRAINT and VALIDATE CONSTRAINT change no type. SQLite has none of the three (DSEL-5).
import { sqlMigrations, type GetApplyError, type GetQueryError } from "../../src/core/sql-database.ts"
import { mockDriver, sqliteMockDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

type Code<E> = E extends { __sql_parser_error_code__: infer C } ? C : E

const db = sqlMigrations({ driver: mockDriver })
	.apply(
		`create table t (id int primary key, a int);
		 alter table t add constraint t_a_check check (a > 0);
		 alter table t add constraint t_a_key unique (a);
		 alter table t rename constraint t_a_check to t_a_check2;
		 alter table t rename constraint t_a_key to t_a_uniq, rename constraint t_pkey to t_id_pkey;
		 alter table t alter constraint t_a_check2 deferrable initially deferred;
		 alter table t validate constraint t_a_check2;
		 alter table only t add constraint t_a_pos check (a > 0) not valid;
		 alter table t validate constraint t_a_pos;`,
	)
	.database()
const _rows = await db.query(`select id, a from t`)
expectType<typeof _rows>(toBe<Array<{ id: number; a: number | null }>>())

// PGT-25: the new name is known, the old one is gone
type OnConstraint<N extends string> = `insert into t (id, a) values (1, 1) on conflict on constraint ${N} do nothing`
expectType<GetQueryError<typeof db, OnConstraint<"t_a_uniq">>>(toBe<null>())
expectType<GetQueryError<typeof db, OnConstraint<"t_id_pkey">>>(toBe<null>())
expectType<Code<GetQueryError<typeof db, OnConstraint<"t_a_key">>>>(toBe<2220>())
expectType<Code<GetQueryError<typeof db, OnConstraint<"t_pkey">>>>(toBe<2220>())

// #245: a missing name or TO in RENAME CONSTRAINT has its own message
const _base = sqlMigrations({ driver: mockDriver }).apply(`create table t (id int primary key);`)
expectType<Code<GetApplyError<typeof _base, `alter table t rename constraint;`>>>(toBe<5409>())
expectType<Code<GetApplyError<typeof _base, `alter table t rename constraint t_pkey t2;`>>>(toBe<5410>())
expectType<Code<GetApplyError<typeof _base, `alter table t rename constraint t_pkey to;`>>>(toBe<5409>())

// DSEL-5: SQLite has none of them
const _lite = sqlMigrations({ driver: sqliteMockDriver }).apply(`create table t (id integer primary key, a int);`)
type Lite<S extends string> = Code<GetApplyError<typeof _lite, S>>
expectType<Lite<`alter table t rename constraint c to d;`>>(toBe<1900>())
expectType<Lite<`alter table t alter constraint c deferrable;`>>(toBe<1900>())
expectType<Lite<`alter table t validate constraint c;`>>(toBe<1900>())
