// SQLT-18, SQLT-53 (spec PR #42, #296): PostgreSQL's partitions and storage options are 1900 in SQLite.
import { sqlMigrations, type GetApplyError } from "../../src/core/sql-database.ts"
import { sqliteMockDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

type Code<E> = E extends { __sql_parser_error_code__: infer C } ? C : E

const _lite = sqlMigrations({ driver: sqliteMockDriver }).apply(`create table t (id integer primary key, a int);`)
type Lite<S extends string> = Code<GetApplyError<typeof _lite, S>>

expectType<Lite<`create table x (id integer) partition by range (id);`>>(toBe<1900>())
expectType<Lite<`create table x (id integer) partition by list (id);`>>(toBe<1900>())
expectType<Lite<`create table x (id integer) with (fillfactor = 70);`>>(toBe<1900>())
expectType<Lite<`create table x (id integer) tablespace fast;`>>(toBe<1900>())
expectType<Lite<`create table x (id integer) without oids;`>>(toBe<1900>())
expectType<Lite<`create table x partition of t default;`>>(toBe<1900>())
expectType<Lite<`alter table t set (fillfactor = 70);`>>(toBe<1900>())
expectType<Lite<`alter table t reset (fillfactor);`>>(toBe<1900>())
expectType<Lite<`alter table t set tablespace fast;`>>(toBe<1900>())
expectType<Lite<`alter table t attach partition x default;`>>(toBe<1900>())
expectType<Lite<`alter table t detach partition x;`>>(toBe<1900>())
// SQLT-18: an unknown table option is still 1912, and the SQLite options still work
expectType<Lite<`create table x (a int) nonsense`>>(toBe<1912>())
expectType<Lite<`create table x (a integer primary key) strict, without rowid;`>>(toBe<null>())
// review fix: PostgreSQL's tail after a SQLite table option is 1900, not 1105
expectType<Lite<`create table x (id integer) strict with (fillfactor=70);`>>(toBe<1900>())
expectType<Lite<`create table x (id integer primary key) without rowid tablespace q;`>>(toBe<1900>())
expectType<Lite<`create table x (id integer) strict partition by range (id);`>>(toBe<1900>())
expectType<Lite<`create table x (id integer primary key) without rowid, with (a=1);`>>(toBe<1900>())
