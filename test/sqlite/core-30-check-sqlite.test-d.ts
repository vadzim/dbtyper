// Check CORE-30 (SQLite, better-sqlite3 without bigint mode): value aggregates are non-null under a qualifying GROUP BY
import { sqlMigrations, type JsonText } from "../../src/core/sql-database.ts"
import { sqliteDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

const db = sqlMigrations({ driver: sqliteDriver })
	.apply(
		`create table users (id integer not null, name text not null, email text); create table posts (id integer not null, user_id integer not null, title text);`,
	)
	.apply(`create view totals as select user_id, sum(id) as total from posts group by user_id`)
	.database()

// CORE-30: GROUP BY with non-null arguments
const _grouped = await db.query(
	`select user_id, max(p.id) as m, sum(p.id) as s, avg(p.id) as a, group_concat(name) as g, count(*) as c from posts p join users u on u.id = p.user_id group by user_id`,
)
expectType<typeof _grouped>(toBe<{ user_id: number; m: number; s: number; a: number; g: string; c: number }[]>())

// CORE-30: without GROUP BY every aggregate but count stays nullable
const _ungrouped = await db.query(
	`select max(p.id) as m, sum(p.id) as s, avg(p.id) as a, group_concat(name) as g, count(*) as c from posts p join users u on u.id = p.user_id`,
)
expectType<typeof _ungrouped>(
	toBe<{ m: number | null; s: number | null; a: number | null; g: string | null; c: number }[]>(),
)

// CORE-30: a column of an outer join's optional side is a nullable argument (SEL-18)
const _outer = await db.query(
	`select u.id, max(p.id) as m from users u left join posts p on p.user_id = u.id group by u.id`,
)
expectType<typeof _outer>(toBe<{ id: number; m: number | null }[]>())

// CORE-30: a nullable argument and FILTER keep the call nullable
const _kept = await db.query(
	`select user_id, max(title) as t, max(id) filter (where id > 1) as f from posts group by user_id`,
)
expectType<typeof _kept>(toBe<{ user_id: number; t: string | null; f: number | null }[]>())

// CORE-30: a view carries the nullability
const _view = await db.query(`select total from totals`)
expectType<typeof _view>(toBe<{ total: number }[]>())

// CORE-30, SQLT-49: json_group_array and json_group_object are never null, with or without GROUP BY (JSON-13: JsonText)
const _json = await db.query(`select json_group_array(title) as j, json_group_object(title, id) as o from posts`)
expectType<typeof _json>(toBe<{ j: JsonText<readonly (string | null)[]>; o: JsonText<{ [key: string]: number }> }[]>())
const _jsonGrouped = await db.query(
	`select json_group_array(title) as j, json_group_object(title, id) as o from posts group by user_id`,
)
expectType<typeof _jsonGrouped>(
	toBe<{ j: JsonText<readonly (string | null)[]>; o: JsonText<{ [key: string]: number }> }[]>(),
)
