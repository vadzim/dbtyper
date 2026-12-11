// PENDING: Checks of design/not-null-narrowing (spec PR #30) that the current code fails: the implementer's target. Excluded from tsconfig.test.json until implemented; then merge into core-25-26-27-29-32-narrowing-checks.test-d.ts.
import { expectType, toBe } from "../test-utils/type-test-utils.ts"
import { type Both, type PgRows, type LiteRows, pgDb, liteDb } from "../test-utils/narrowing-rows.ts"

// `number` is both dialects' integer here; `Both<S>` is the rows of S in PostgreSQL and in SQLite.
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
