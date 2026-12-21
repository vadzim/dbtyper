// #370: `DELETE … USING v` where `v` is a user view puts the view's columns in scope, as FROM does (DML-22).
import { sqlMigrations } from "../../src/core/sql-database.ts"
import { mockDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

const db = sqlMigrations({ driver: mockDriver })
	.apply(
		`create table users (id integer not null primary key, name text not null);
		 create table bans (user_id integer not null, reason text);
		 create view banned as select user_id, reason from bans;`,
	)
	.database()

const _del = await db.query(
	`delete from users using banned where users.id = banned.user_id and banned.reason is not null`,
)
expectType<typeof _del>(toBe<[]>())
const _ret = await db.query(`delete from users using banned b where users.id = b.user_id returning users.id`)
expectType<typeof _ret>(toBe<{ id: number }[]>())
const _cols = await db.query(`delete from users using banned where users.id = user_id returning banned.reason, name`)
expectType<typeof _cols>(toBe<{ reason: string | null; name: string }[]>())
