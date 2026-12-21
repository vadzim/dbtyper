// #359 Check DML-21, "a CTE is not a column" (verification/dml.md @ 61960fc), in both dialects.
import { sqlMigrations, type GetQueryError } from "../../src/core/sql-database.ts"
import type { DbtyperError } from "../../src/dbtyper-error.ts"
import { mockDriver, sqliteMockDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

const ddl = `create table users (id text not null primary key, name text not null, email text);
create table users_backup (id text not null primary key);`
const pg = sqlMigrations({ driver: mockDriver }).apply(ddl).database()
const lite = sqlMigrations({ driver: sqliteMockDriver }).apply(ddl).database()
type Code<E> = E extends DbtyperError<infer C, string> ? C : E
type BothCode<S extends string> = [Code<GetQueryError<typeof pg, S>>, Code<GetQueryError<typeof lite, S>>]

// Check DML-21: RETURNING x where x is only a CTE column
expectType<BothCode<"with c as (select 1 as x) delete from users returning x">>(toBe<[2300, 2300]>())
// Check DML-21: RETURNING * gives only the target's columns
const q = "with c as (select 1 as x) delete from users returning *"
const _pg = await pg.query(q)
expectType<typeof _pg>(toBe<{ id: string; name: string; email: string | null }[]>())
const _lite = await lite.query(q)
expectType<typeof _lite>(toBe<{ id: string; name: string; email: string | null }[]>())
