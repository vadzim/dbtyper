// Check CORE-30 (PostgreSQL): value aggregates are non-null under a qualifying GROUP BY
import { sqlMigrations } from "../../src/core/sql-database.ts"
import { mockDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

const db = sqlMigrations({ driver: mockDriver })
	.apply(
		`create table users (id integer not null, name text not null, email text); create table posts (id integer not null, user_id integer not null, title text);`,
	)
	.apply(`create view totals as select user_id, sum(id) as total from posts group by user_id`)
	.database()

// CORE-30: GROUP BY with non-null arguments
const _grouped = await db.query(
	`select user_id, max(p.id) as m, sum(p.id) as s, avg(p.id) as a, string_agg(name, ',') as g, count(*) as c from posts p join users u on u.id = p.user_id group by user_id`,
)
expectType<typeof _grouped>(toBe<{ user_id: number; m: number; s: string; a: string; g: string; c: string }[]>())

// CORE-30: without GROUP BY every aggregate but count stays nullable
const _ungrouped = await db.query(
	`select max(p.id) as m, sum(p.id) as s, avg(p.id) as a, string_agg(name, ',') as g, count(*) as c from posts p join users u on u.id = p.user_id`,
)
expectType<typeof _ungrouped>(
	toBe<{ m: number | null; s: string | null; a: string | null; g: string | null; c: string }[]>(),
)

// CORE-30: a column of an outer join's optional side is a nullable argument (SEL-18)
const _outer = await db.query(
	`select u.id, max(p.id) as m from users u left join posts p on p.user_id = u.id group by u.id`,
)
expectType<typeof _outer>(toBe<{ id: number; m: number | null }[]>())

// CORE-30: a nullable argument, FILTER and OVER keep the call nullable
const _kept = await db.query(
	`select user_id, max(title) as t, max(id) filter (where id > 1) as f, sum(id) over () as w from posts group by user_id, id`,
)
expectType<typeof _kept>(toBe<{ user_id: number; t: string | null; f: number | null; w: string | null }[]>())

// CORE-30: an argument narrowed by WHERE (CORE-24) is non-null
const _narrowed = await db.query(`select user_id, max(title) as t from posts where title is not null group by user_id`)
expectType<typeof _narrowed>(toBe<{ user_id: number; t: string }[]>())

// CORE-30: HAVING alone is no GROUP BY
const _having = await db.query(`select max(id) as m from users having count(*) > 0`)
expectType<typeof _having>(toBe<{ m: number | null }[]>())

// CORE-30: a view, a derived table carry the nullability
const _view = await db.query(`select total from totals`)
expectType<typeof _view>(toBe<{ total: string }[]>())
const _derived = await db.query(`select d.m from (select max(id) as m from posts group by user_id) d`)
expectType<typeof _derived>(toBe<{ m: number }[]>())

// CORE-30: an aggregate that is NULL only on no rows is non-null under GROUP BY whatever the argument;
// its elements are as nullable as the argument (PGT-27, #325)
const _arr = await db.query(`select user_id, array_agg(title) as t from posts group by user_id`)
expectType<typeof _arr>(toBe<{ user_id: number; t: readonly (string | null)[] }[]>())
const _arrAll = await db.query(`select array_agg(title) as t from posts`)
expectType<typeof _arrAll>(toBe<{ t: readonly (string | null)[] | null }[]>())
