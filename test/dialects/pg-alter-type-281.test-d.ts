// #281 (PGT-13, TYPE-18; SPEC-Q TYPE-RENAME-TO): ALTER TYPE … RENAME TO keeps an enum label that looks like the type's
// name, and a domain or composite type gets an error that says what it is (3216), not "does not exist" (3207).
import { sqlMigrations, type GetApplyError } from "../../src/core/sql-database.ts"
import { mockDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

// TYPE-18: the label 'public.mood' is a label, not a mark of the type
const db = sqlMigrations({ driver: mockDriver })
	.apply(
		`create type mood as enum ('public.mood', 'ok');
		 create table t (id int primary key, m mood not null);
		 create view v as select id from t where m = 'ok';
		 alter type mood rename to mood2;
		 insert into t (id, m) values (1, 'public.mood');`,
	)
	.database()
const _rows = await db.query(`select m from t`)
expectType<typeof _rows>(toBe<{ m: "public.mood" | "ok" }[]>())

type Code<S extends string> = GetApplyError<typeof _base, S> extends { __sql_parser_error_code__: infer C } ? C : null
type Message<S extends string> = GetApplyError<typeof _base, S> extends { __sql_parser_error__: infer M } ? M : null
const _base = sqlMigrations({ driver: mockDriver }).apply(
	`create type mood as enum ('x'); create domain pos as int check (value > 0); create type pair as (a int, b int);`,
)

// PGT-13: a domain or composite type exists: 3216, also with IF EXISTS (it is not skipped silently)
expectType<Code<`alter type pos rename to pos2;`>>(toBe<3216>())
expectType<Code<`alter type pair rename to pair2;`>>(toBe<3216>())
expectType<Code<`alter type if exists pair add value 'x';`>>(toBe<3216>())
expectType<Message<`alter type pair rename to pair2;`>>(
	toBe<"Type public.pair is not an enum; ALTER TYPE changes enums only here: drop the type and create it again">(),
)
// an absent type: 3207, skipped with IF EXISTS
expectType<Code<`alter type nope rename to x;`>>(toBe<3207>())
expectType<Code<`alter type if exists nope rename to x;`>>(toBe<null>())
// 3215 names a next step
expectType<Message<`alter type mood rename to pair;`>>(
	toBe<"Type pair already exists; pick another name or drop that type first">(),
)
