// CORE-25, CORE-26, CORE-27, CORE-29, CORE-32 narrowing Checks (verification/core-typing.md @ dbtyper-spec design/not-null-narrowing 406fdcc).
import { expectType, toBe } from "../test-utils/type-test-utils.ts"
import type { GetQueryError } from "../../src/core/sql-database.ts"
import type { DbtyperError } from "../../src/dbtyper-error.ts"
import { type Both, type PgRows, type LiteRows, pgDb, liteDb } from "../test-utils/narrowing-rows.ts"

// `number` is both dialects' integer here; `Both<S>` is the rows of S in PostgreSQL and in SQLite.
expectType<Both<`select u.email, p.title from users u join posts p on p.title = u.email`>>(
	toBe<[{ email: string; title: string }[], { email: string; title: string }[]]>(),
) // Check CORE-25
expectType<Both<`select u.email, p.title from users u cross join posts p where u.email = p.title`>>(
	toBe<[{ email: string; title: string }[], { email: string; title: string }[]]>(),
) // Check CORE-25
expectType<Both<`select t.post_id from tags t inner join posts p on p.id = t.post_id and t.label is not null`>>(
	toBe<[{ post_id: number }[], { post_id: number }[]]>(),
) // Check CORE-25
expectType<Both<`select t.label from tags t join posts p on p.id = t.post_id and t.label is not null`>>(
	toBe<[{ label: string }[], { label: string }[]]>(),
) // Check CORE-25
expectType<Both<`select post_id from tags t1 join tags t2 using (post_id)`>>(
	toBe<[{ post_id: number }[], { post_id: number }[]]>(),
) // Check CORE-25
expectType<Both<`select t1.post_id as a, t2.post_id as b from tags t1 join tags t2 using (post_id)`>>(
	toBe<[{ a: number; b: number }[], { a: number; b: number }[]]>(),
) // Check CORE-25
expectType<Both<`select u.email from users u join posts p on p.title is not distinct from u.email`>>(
	toBe<[{ email: string | null }[], { email: string | null }[]]>(),
) // Check CORE-25
expectType<Both<`select title from posts where 'x' in (title, 'y')`>>(
	toBe<[{ title: string | null }[], { title: string | null }[]]>(),
) // Check CORE-32
expectType<Both<`select email from users where email not in (select title from posts)`>>(
	toBe<[{ email: string | null }[], { email: string | null }[]]>(),
) // Check CORE-32
expectType<Both<`select title from posts where 'm' not between title and 'z'`>>(
	toBe<[{ title: string | null }[], { title: string | null }[]]>(),
) // Check CORE-32
expectType<Both<`select u.email, p.title from users u left join posts p on p.title = u.email`>>(
	toBe<[{ email: string | null; title: string | null }[], { email: string | null; title: string | null }[]]>(),
) // Check CORE-26
expectType<
	Both<`select p.title, p.user_id from users u left join posts p on p.user_id = u.id where p.title is not null`>
>(toBe<[{ title: string; user_id: number | null }[], { title: string; user_id: number | null }[]]>()) // Check CORE-26
expectType<
	Both<`select t.post_id from tags t join posts p on p.id = t.post_id right join users u on u.id = p.user_id`>
>(toBe<[{ post_id: number | null }[], { post_id: number | null }[]]>()) // Check CORE-26
expectType<Both<`select p.title from users u left join posts p on p.user_id = u.id and p.title like 'a%'`>>(
	toBe<[{ title: string | null }[], { title: string | null }[]]>(),
) // Check CORE-26
expectType<Both<`select p.title from posts p right join users u on p.title > u.email`>>(
	toBe<[{ title: string | null }[], { title: string | null }[]]>(),
) // Check CORE-26
expectType<Both<`select u.email, p.title from users u full join posts p on p.title < u.email`>>(
	toBe<[{ email: string | null; title: string | null }[], { email: string | null; title: string | null }[]]>(),
) // Check CORE-26
expectType<Both<`select email from users where email is not null or id = 1`>>(
	toBe<[{ email: string | null }[], { email: string | null }[]]>(),
) // Check CORE-27
expectType<Both<`select email from users where lower(email) is not null`>>(
	toBe<[{ email: string | null }[], { email: string | null }[]]>(),
) // Check CORE-27
expectType<Both<`select email from users where coalesce(email, '') <> ''`>>(
	toBe<[{ email: string | null }[], { email: string | null }[]]>(),
) // Check CORE-27
expectType<Both<`select email from users where (case when id > 0 then email end) is not null`>>(
	toBe<[{ email: string | null }[], { email: string | null }[]]>(),
) // Check CORE-27
expectType<Both<`select email from users where id in (select id from users where email is not null)`>>(
	toBe<[{ email: string | null }[], { email: string | null }[]]>(),
) // Check CORE-27
expectType<Both<`select (select u2.email from users u2 where u2.email is not null limit 1) as e from users`>>(
	toBe<[{ e: string | null }[], { e: string | null }[]]>(),
) // Check CORE-27
expectType<Both<`select email from users where email = 'a' or id = 1`>>(
	toBe<[{ email: string | null }[], { email: string | null }[]]>(),
) // Check CORE-27
expectType<Both<`select email from users where email is distinct from 'a'`>>(
	toBe<[{ email: string | null }[], { email: string | null }[]]>(),
) // Check CORE-27
expectType<LiteRows<`select email from users where email is not 'a'`>>(toBe<{ email: string | null }[]>()) // Check CORE-27 (SQLite)
expectType<Both<`select email from users where case when id > 0 then email = 'a' else true end`>>(
	toBe<[{ email: string | null }[], { email: string | null }[]]>(),
) // Check CORE-27
expectType<Both<`select email from users where coalesce(email = 'a', true)`>>(
	toBe<[{ email: string | null }[], { email: string | null }[]]>(),
) // Check CORE-27
expectType<Both<`select u.email from users u where exists (select 1 from posts p where p.title = u.email)`>>(
	toBe<[{ email: string | null }[], { email: string | null }[]]>(),
) // Check CORE-27
expectType<Both<`select email from users where not (email is not null)`>>(
	toBe<[{ email: string | null }[], { email: string | null }[]]>(),
) // Check CORE-27
expectType<PgRows<`select email from users where email = any(array['a'])`>>(toBe<{ email: string | null }[]>()) // Check CORE-27 (PostgreSQL)
expectType<Both<`delete from users where email is not null returning email`>>(
	toBe<[{ email: string }[], { email: string }[]]>(),
) // Check CORE-29
expectType<Both<`update users set name = 'x' where email is not null returning email, name`>>(
	toBe<[{ email: string; name: string }[], { email: string; name: string }[]]>(),
) // Check CORE-29
expectType<Both<`update users set email = null where email is not null returning email`>>(
	toBe<[{ email: string | null }[], { email: string | null }[]]>(),
) // Check CORE-29
expectType<Both<`update users set name = 'x' from posts where posts.title = users.email returning posts.title`>>(
	toBe<[{ title: string }[], { title: string }[]]>(),
) // Check CORE-29
expectType<
	Both<`insert into users (name, email) select title, title from posts where title is not null returning email`>
>(toBe<[{ email: string | null }[], { email: string | null }[]]>()) // Check CORE-29

// Check CORE-32: `{ p: null }` for `email = :p` is dbtyper:2509 (CORE-6 types `p` as `string`), in both dialects
const _core32p = `select email from users where email = :p` as const
// @ts-expect-error
await pgDb.query(_core32p, { p: null })
// @ts-expect-error
await liteDb.query(_core32p, { p: null })
expectType<GetQueryError<typeof pgDb, typeof _core32p, { p: null }> extends DbtyperError<2509, string> ? true : false>(
	toBe<true>(),
)
expectType<
	GetQueryError<typeof liteDb, typeof _core32p, { p: null }> extends DbtyperError<2509, string> ? true : false
>(toBe<true>())

// Formerly the .pending file: the Checks this implementation made pass.
const _pgP = await pgDb.query("select email from users where email = :p", { p: "x" })
const _liteP = await liteDb.query("select email from users where email = :p", { p: "x" })
expectType<typeof _pgP>(toBe<{ email: string }[]>()) // Check CORE-32 (parameter: three-valued logic, :p NULL passes no row)
expectType<typeof _liteP>(toBe<{ email: string }[]>()) // Check CORE-32 (parameter)
expectType<Both<`select email from users where not (email is null)`>>(
	toBe<[{ email: string }[], { email: string }[]]>(),
) // Check CORE-32
expectType<Both<`select email from users where email = 'a'`>>(toBe<[{ email: string }[], { email: string }[]]>()) // Check CORE-32
expectType<Both<`select email from users where email <> 'a'`>>(toBe<[{ email: string }[], { email: string }[]]>()) // Check CORE-32
expectType<Both<`select email from users where email != 'a'`>>(toBe<[{ email: string }[], { email: string }[]]>()) // Check CORE-32
expectType<Both<`select email from users where email < 'a'`>>(toBe<[{ email: string }[], { email: string }[]]>()) // Check CORE-32
expectType<Both<`select email from users where email <= 'a'`>>(toBe<[{ email: string }[], { email: string }[]]>()) // Check CORE-32
expectType<Both<`select email from users where email > 'a'`>>(toBe<[{ email: string }[], { email: string }[]]>()) // Check CORE-32
expectType<Both<`select email from users where email >= 'a'`>>(toBe<[{ email: string }[], { email: string }[]]>()) // Check CORE-32
expectType<Both<`select email from users where 'a' < email`>>(toBe<[{ email: string }[], { email: string }[]]>()) // Check CORE-32
expectType<Both<`select email from users where email = lower(name)`>>(
	toBe<[{ email: string }[], { email: string }[]]>(),
) // Check CORE-32
expectType<Both<`select u.email, p.title from users u join posts p on p.title <> u.email`>>(
	toBe<[{ email: string; title: string }[], { email: string; title: string }[]]>(),
) // Check CORE-32
expectType<Both<`select u.email, p.title from users u cross join posts p where u.email < p.title`>>(
	toBe<[{ email: string; title: string }[], { email: string; title: string }[]]>(),
) // Check CORE-32
expectType<Both<`select email from users where email like '%@x'`>>(toBe<[{ email: string }[], { email: string }[]]>()) // Check CORE-32
expectType<Both<`select email from users where email not like '%@x'`>>(
	toBe<[{ email: string }[], { email: string }[]]>(),
) // Check CORE-32
expectType<Both<`select p.title from users u join posts p on p.user_id = u.id and u.name like p.title`>>(
	toBe<[{ title: string }[], { title: string }[]]>(),
) // Check CORE-32
expectType<PgRows<`select email from users where email ilike '%@X'`>>(toBe<{ email: string }[]>()) // Check CORE-32 (PostgreSQL)
expectType<Both<`select email from users where email in ('a', 'b')`>>(
	toBe<[{ email: string }[], { email: string }[]]>(),
) // Check CORE-32
expectType<Both<`select email from users where email in (select title from posts)`>>(
	toBe<[{ email: string }[], { email: string }[]]>(),
) // Check CORE-32
expectType<Both<`select email from users where email not in ('a')`>>(toBe<[{ email: string }[], { email: string }[]]>()) // Check CORE-32
expectType<Both<`select email from users where email between 'a' and 'm'`>>(
	toBe<[{ email: string }[], { email: string }[]]>(),
) // Check CORE-32
expectType<Both<`select email from users where email not between 'a' and 'm'`>>(
	toBe<[{ email: string }[], { email: string }[]]>(),
) // Check CORE-32
expectType<Both<`select title from posts where 'm' between title and 'z'`>>(
	toBe<[{ title: string }[], { title: string }[]]>(),
) // Check CORE-32
expectType<Both<`select email from users where not (email = 'a')`>>(toBe<[{ email: string }[], { email: string }[]]>()) // Check CORE-32
expectType<Both<`select email from users where not (email like 'a%')`>>(
	toBe<[{ email: string }[], { email: string }[]]>(),
) // Check CORE-32
expectType<Both<`select email from users group by email having email > 'a'`>>(
	toBe<[{ email: string }[], { email: string }[]]>(),
) // Check CORE-32
expectType<Both<`select p.title from users u left join posts p on p.user_id = u.id where p.title > ''`>>(
	toBe<[{ title: string }[], { title: string }[]]>(),
) // Check CORE-32
expectType<PgRows<`select email from users where (email = 'a') is not true`>>(toBe<{ email: string | null }[]>()) // Check CORE-27 (PostgreSQL)
expectType<PgRows<`select email from users where (email = 'a') is unknown`>>(toBe<{ email: string | null }[]>()) // Check CORE-27 (PostgreSQL)
expectType<Both<`delete from users where email like '%@x' returning email`>>(
	toBe<[{ email: string }[], { email: string }[]]>(),
) // Check CORE-29
