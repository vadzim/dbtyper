// #359 Check SEL-7 (verification/select.md @ 246e3d6): a later UNION branch needs no alias, in both dialects.
import { sqlMigrations } from "../../src/core/sql-database.ts"
import { mockDriver, sqliteMockDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

const ddl = `create table users (id integer not null, name text not null);`
const pg = sqlMigrations({ driver: mockDriver }).apply(ddl).database()
const lite = sqlMigrations({ driver: sqliteMockDriver }).apply(ddl).database()
const q = `select id, name from users union all select 1, 'x' || name from users;`

// Check SEL-7: no 3402 for the second branch
const _pg = await pg.query(q)
expectType<typeof _pg>(toBe<{ id: number; name: string }[]>())
const _lite = await lite.query(q)
expectType<typeof _lite>(toBe<{ id: number; name: string }[]>())
