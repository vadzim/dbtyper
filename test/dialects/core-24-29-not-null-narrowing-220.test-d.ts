// #220: narrowing by `IS NOT NULL` and column = column, CORE-24…CORE-29 Check lines, in both dialects.
import { sqlMigrations } from "../../src/core/sql-database.ts"
import type { JsqlDatabaseShape } from "../../src/core/jsql-shapes.ts"
import type { DriverConfig, ParamsDriverConfig } from "../../src/core/sql-driver.ts"
import type { QueryReturnType } from "../../src/core/sql-query-types.ts"
import type { EmptyExpressionParams } from "../../src/parser/parse-expression-ast.ts"
import { mockDriver, sqliteMockDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

const ddl = `
create table users (id integer not null default 0, name text not null, email text);
create table posts (id integer not null, user_id integer not null, title text);
create table tags (post_id integer, label text);
create view v as select email from users where email is not null;
create table t2 as select email from users where email is not null;
`
const _pg = sqlMigrations({ driver: mockDriver }).apply(ddl).database()
const _lite = sqlMigrations({ driver: sqliteMockDriver }).apply(ddl).database()

type Rows<D, S extends string> = D extends {
	__db(): infer Db extends JsqlDatabaseShape
	__config(): infer Config extends DriverConfig
}
	? QueryReturnType<ParamsDriverConfig<Config, null>, Db, S, EmptyExpressionParams>
	: never
/** The rows of `S` in PostgreSQL and in SQLite (`number` is both dialects' integer here). */
type Both<S extends string> = [Rows<typeof _pg, S>, Rows<typeof _lite, S>]

// Check CORE-24
expectType<Both<`select email, email as e, email || '!' as x from users where email is not null`>>(
	toBe<[{ email: string; e: string; x: string }[], { email: string; e: string; x: string }[]]>(),
)
expectType<Both<`select * from users where (email is not null and id > 1) and name <> ''`>>(
	toBe<[{ id: number; name: string; email: string }[], { id: number; name: string; email: string }[]]>(),
)
expectType<
	Both<`select u1.email as a, u2.email as b from users u1 join users u2 on u2.id = u1.id where u1.email is not null`>
>(toBe<[{ a: string; b: string | null }[], { a: string; b: string | null }[]]>())
expectType<Both<`select email from users group by email having email is not null`>>(
	toBe<[{ email: string }[], { email: string }[]]>(),
)
expectType<Both<`select email from users where email is not null order by id limit 1`>>(
	toBe<[{ email: string }[], { email: string }[]]>(),
)
// CORE-24: `alias.*` and qualified spellings
expectType<Both<`select u.* from users u where u.email is not null`>>(
	toBe<[{ id: number; name: string; email: string }[], { id: number; name: string; email: string }[]]>(),
)
expectType<Both<`select u.email from users u where (u.email) is not null`>>(
	toBe<[{ email: string }[], { email: string }[]]>(),
)
// CORE-24: a HAVING test of a column that is no GROUP BY key narrows nothing
expectType<Both<`select count(*) as c, email from users group by email having count(email) > 0`>>(
	toBe<[{ c: string; email: string | null }[], { c: number; email: string | null }[]]>(),
)

// Check CORE-25
expectType<Both<`select u.email, p.title from users u join posts p on p.title = u.email`>>(
	toBe<[{ email: string; title: string }[], { email: string; title: string }[]]>(),
)
expectType<Both<`select u.email, p.title from users u cross join posts p where u.email = p.title`>>(
	toBe<[{ email: string; title: string }[], { email: string; title: string }[]]>(),
)
expectType<Both<`select t.post_id from tags t inner join posts p on p.id = t.post_id and t.label is not null`>>(
	toBe<[{ post_id: number }[], { post_id: number }[]]>(),
)
expectType<Both<`select t.label from tags t join posts p on p.id = t.post_id and t.label is not null`>>(
	toBe<[{ label: string }[], { label: string }[]]>(),
)
expectType<Both<`select post_id from tags t1 join tags t2 using (post_id)`>>(
	toBe<[{ post_id: number }[], { post_id: number }[]]>(),
)
// CORE-32 (spec 44bd669): `<>` between two columns of an inner join's ON narrows both (was CORE-25's `=` only)
expectType<Both<`select u.email from users u join posts p on p.title <> u.email`>>(
	toBe<[{ email: string }[], { email: string }[]]>(),
)
expectType<Both<`select u.email from users u join posts p on p.title is not distinct from u.email`>>(
	toBe<[{ email: string | null }[], { email: string | null }[]]>(),
)
// CORE-25: an inner NATURAL JOIN's shared columns
expectType<Both<`select post_id, label from tags t1 natural join tags t2`>>(
	toBe<[{ post_id: number; label: string }[], { post_id: number; label: string }[]]>(),
)

// CORE-25: each side's qualified copy of a USING / NATURAL key
expectType<Both<`select t1.post_id as a, t2.post_id as b from tags t1 join tags t2 using (post_id)`>>(
	toBe<[{ a: number; b: number }[], { a: number; b: number }[]]>(),
)
expectType<Both<`select t1.post_id as a, t2.post_id as b from tags t1 natural join tags t2`>>(
	toBe<[{ a: number; b: number }[], { a: number; b: number }[]]>(),
)
expectType<Both<`select t1.post_id as a, t2.post_id as b from tags t1 left join tags t2 using (post_id)`>>(
	toBe<[{ a: number | null; b: number | null }[], { a: number | null; b: number | null }[]]>(),
)

// Check CORE-26
expectType<Both<`select u.email, p.title from users u left join posts p on p.title = u.email`>>(
	toBe<[{ email: string | null; title: string | null }[], { email: string | null; title: string | null }[]]>(),
)
expectType<
	Both<`select p.title, p.user_id from users u left join posts p on p.user_id = u.id where p.title is not null`>
>(toBe<[{ title: string; user_id: number | null }[], { title: string; user_id: number | null }[]]>())
expectType<
	Both<`select t.post_id from tags t join posts p on p.id = t.post_id right join users u on u.id = p.user_id`>
>(toBe<[{ post_id: number | null }[], { post_id: number | null }[]]>())

// Check CORE-27
expectType<Both<`select email from users where email is not null or id = 1`>>(
	toBe<[{ email: string | null }[], { email: string | null }[]]>(),
)
// CORE-32 (spec 44bd669): `NOT (c IS NULL)` narrows `c` like `c IS NOT NULL`
expectType<Both<`select email from users where not (email is null)`>>(
	toBe<[{ email: string }[], { email: string }[]]>(),
)
expectType<Both<`select email from users where lower(email) is not null`>>(
	toBe<[{ email: string | null }[], { email: string | null }[]]>(),
)
expectType<Both<`select email from users where coalesce(email, '') <> ''`>>(
	toBe<[{ email: string | null }[], { email: string | null }[]]>(),
)
expectType<Both<`select email from users where (case when id > 0 then email end) is not null`>>(
	toBe<[{ email: string | null }[], { email: string | null }[]]>(),
)
expectType<Both<`select email from users where id in (select id from users where email is not null)`>>(
	toBe<[{ email: string | null }[], { email: string | null }[]]>(),
)
expectType<Both<`select (select u2.email from users u2 where u2.email is not null limit 1) as e from users`>>(
	toBe<[{ e: string | null }[], { e: string | null }[]]>(),
)
// CORE-27: a subquery's WHERE on an outer column narrows nothing outside
expectType<
	Both<`select u.email from users u where exists (select 1 from posts p where u.email is not null and p.user_id = u.id)`>
>(toBe<[{ email: string | null }[], { email: string | null }[]]>())

// Check CORE-28
expectType<Both<`select d.email from (select email from users where email is not null) d`>>(
	toBe<[{ email: string }[], { email: string }[]]>(),
)
expectType<Both<`with c as (select email from users where email is not null) select email from c`>>(
	toBe<[{ email: string }[], { email: string }[]]>(),
)
expectType<Both<`select email from v`>>(toBe<[{ email: string }[], { email: string }[]]>())
expectType<Both<`select d.e from (select email as e from users) d where d.e is not null`>>(
	toBe<[{ e: string }[], { e: string }[]]>(),
)
expectType<Both<`select email from users where email is not null union all select title from posts`>>(
	toBe<[{ email: string | null }[], { email: string | null }[]]>(),
)
expectType<
	Both<`select email from users where email is not null union all select title from posts where title is not null`>
>(toBe<[{ email: string }[], { email: string }[]]>())
expectType<Both<`select max(email) as m from users where email is not null`>>(
	toBe<[{ m: string | null }[], { m: string | null }[]]>(),
)
expectType<Both<`select email from t2`>>(toBe<[{ email: string | null }[], { email: string | null }[]]>())

// Check CORE-29
expectType<Both<`delete from users where email is not null returning email`>>(
	toBe<[{ email: string }[], { email: string }[]]>(),
)
expectType<Both<`update users set name = 'x' where email is not null returning email, name`>>(
	toBe<[{ email: string; name: string }[], { email: string; name: string }[]]>(),
)
expectType<Both<`update users set email = null where email is not null returning email`>>(
	toBe<[{ email: string | null }[], { email: string | null }[]]>(),
)
// DML-22: SQLite's RETURNING reads the target only, so the narrowed column is the target's
expectType<Both<`update users set name = 'x' from posts where posts.title = users.email returning users.email`>>(
	toBe<[{ email: string }[], { email: string }[]]>(),
)
expectType<
	Both<`insert into users (name, email) select title, title from posts where title is not null returning email`>
>(toBe<[{ email: string | null }[], { email: string | null }[]]>())
// CORE-24: `schema.table.column` reads the FROM item's column (PostgreSQL; SQLite has the schema `main`)
expectType<Rows<typeof _pg, `select public.users.email from users where public.users.email is not null`>>(
	toBe<{ email: string }[]>(),
)
expectType<Rows<typeof _lite, `select main.users.email from users where users.email is not null`>>(
	toBe<{ email: string }[]>(),
)
// SEL-18: and so its outer-join nullability
expectType<Rows<typeof _pg, `select public.posts.user_id from users left join posts on posts.user_id = users.id`>>(
	toBe<{ user_id: number | null }[]>(),
)
