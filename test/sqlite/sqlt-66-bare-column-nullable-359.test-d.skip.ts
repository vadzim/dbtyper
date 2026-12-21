// #359 CHECK FAILS SQLT-66 (skipped): in an aggregate query without GROUP BY a bare column is nullable
// (`select name, count(*) from users` -> { name: string | null; "count(*)": number }); dbtyper gives `name: string`.
import { sqlMigrations } from "../../src/core/sql-database.ts"
import { sqliteMockDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

const lite = sqlMigrations({ driver: sqliteMockDriver })
	.apply(`create table users (id integer primary key, name text not null, email text not null, score real);`)
	.database()
const _bare = await lite.query("select name, count(*) from users")
expectType<typeof _bare>(toBe<{ name: string | null; "count(*)": number }[]>())
