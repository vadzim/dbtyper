// #359 CHECK FAILS DML-21 (skipped): `c.id is null` with `c` only a CTE name in the UPDATE's WHERE must be dbtyper:2300
// (the name only in FROM and subqueries); dbtyper accepts it in both dialects (no error).
import { sqlMigrations, type GetQueryError } from "../../src/core/sql-database.ts"
import type { DbtyperError } from "../../src/dbtyper-error.ts"
import { mockDriver, sqliteMockDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

const ddl = `create table users (id text not null primary key, name text not null, email text);
create table users_backup (id text not null primary key);`
const _pg = sqlMigrations({ driver: mockDriver }).apply(ddl).database()
const _lite = sqlMigrations({ driver: sqliteMockDriver }).apply(ddl).database()
type Code<E> = E extends DbtyperError<infer C, string> ? C : E
type BothCode<S extends string> = [Code<GetQueryError<typeof _pg, S>>, Code<GetQueryError<typeof _lite, S>>]
// Check DML-21: the name of a CTE is only in FROM and subqueries
expectType<
	BothCode<"with c as (select id from users_backup) update users set email = null where id = id and c.id is null">
>(toBe<[2300, 2300]>())
