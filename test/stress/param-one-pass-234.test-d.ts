// #234: parameters typed where they stand, in one pass (src/core/param-probe-once.ts). No behaviour change is
// the requirement, so every query here is derived twice, in one pass and by the retry loop it replaces, and both must
// give the same parameter types (CORE-6), the same error (CORE-7, PARAM-13, PARAM-14 and the parser's own) and the
// same result; the expected value says which of the two the query took. Both dialects.
// A stress file (#235): 182 queries derived twice cost about 2.9M instantiations, kept out of the everyday test check.
import { sqlMigrations } from "../../src/core/sql-database.ts"
import { postgresSqlDriver } from "../../src/postgres/index.ts"
import { sqliteDriver } from "../test-utils/test-databases.ts"
import type { OnePassAgainstRetryLoop } from "../test-utils/query-param-types.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

const schema = `
	create table users (id integer not null, name text, email text not null, age integer, constraint users_pkey primary key (id));
	create table posts (id integer not null, user_id integer not null, title text not null, body text, constraint posts_pkey primary key (id));
`
const _pg = sqlMigrations({ driver: postgresSqlDriver({ sql: undefined as never }) })
	.apply(schema)
	.database()
const _lt = sqlMigrations({ driver: sqliteDriver }).apply(schema).database()

type Pg<Stmt extends string, Values extends Record<string, unknown> | readonly unknown[]> = OnePassAgainstRetryLoop<
	typeof _pg,
	Stmt,
	Values
>
type Lt<Stmt extends string, Values extends Record<string, unknown> | readonly unknown[]> = OnePassAgainstRetryLoop<
	typeof _lt,
	Stmt,
	Values
>

expectType<Pg<`select id, name from users where id = $1`, [1]>>(toBe<"in place">())
expectType<Pg<`select id, name from users where id = $1 and age > $2`, [1, 2]>>(toBe<"in place">())
expectType<Pg<`select id from users where id = :id`, { id: 1 }>>(toBe<"in place">())
expectType<Pg<`select id from users where id = :id and name = :name`, { id: 1; name: "a" }>>(toBe<"in place">())
expectType<Pg<`select id from users where id = :id and nosuch = 3`, { id: 1 }>>(toBe<"error">())
expectType<Pg<`select id from users where nosuch = 3 and id = :id`, { id: 1 }>>(toBe<"error">())
expectType<Lt<`select id from users where nosuch = 3 and id = :id`, { id: 1 }>>(toBe<"error">())
expectType<Pg<`select id from users where id = :id and name = 3`, { id: 1 }>>(toBe<"error">())
expectType<Pg<`select id from users where id = :id or name = :id`, { id: 1 }>>(toBe<"error">())
expectType<Pg<`select id from users where (:id is null or id = :id)`, { id: null }>>(toBe<"retry loop">())
expectType<Pg<`select id from users where :a = :b`, { a: 1; b: 2 }>>(toBe<"error">())
expectType<Pg<`select id from users where :a = :b and id = :a`, { a: 1; b: 2 }>>(toBe<"in place">())
expectType<Pg<`select id from users where :a = :b and id = :c`, { a: 1; b: 2; c: 3 }>>(toBe<"error">())
expectType<Lt<`select id from users where :a = :b and id = :c`, { a: 1; b: 2; c: 3 }>>(toBe<"error">())
expectType<Pg<`select id from users where id = :c and :a = :b`, { a: 1; b: 2; c: 3 }>>(toBe<"error">())
expectType<Pg<`select id from users where id between :lo and :hi`, { lo: 1; hi: 2 }>>(toBe<"in place">())
expectType<Pg<`select id from users where id in (:a, :b, 3)`, { a: 1; b: 2 }>>(toBe<"in place">())
expectType<Pg<`select id from users where name like :pat`, { pat: "a%" }>>(toBe<"in place">())
expectType<Pg<`select id from users where name = coalesce(:a, :b)`, { a: "x"; b: "y" }>>(toBe<"in place">())
expectType<Pg<`select id from users where lower(name) = lower(:n)`, { n: "x" }>>(toBe<"in place">())
expectType<Lt<`select id from users where lower(name) = lower(:n)`, { n: "x" }>>(toBe<"in place">())
expectType<Pg<`select id from users where id = -:n`, { n: 1 }>>(toBe<"in place">())
expectType<Pg<`select id from users where :flag`, { flag: true }>>(toBe<"in place">())
expectType<Pg<`select id from users where not :flag and id = :id`, { flag: true; id: 1 }>>(toBe<"in place">())
expectType<Pg<`select id from users where id = :id + 1`, { id: 1 }>>(toBe<"in place">())
expectType<Pg<`select id from users where cast(:x as integer) = id`, { x: 1 }>>(toBe<"in place">())
expectType<Pg<`select :v as v from users where id = :id`, { v: 1; id: 1 }>>(toBe<"error">())
expectType<Lt<`select :v as v from users where id = :id`, { v: 1; id: 1 }>>(toBe<"error">())
expectType<Pg<`select :id as v from users where id = :id`, { id: 1 }>>(toBe<"retry loop">())
expectType<Pg<`select cast(:v as text) as v from users where id = :id`, { v: "a"; id: 1 }>>(toBe<"in place">())
expectType<Pg<`select id from users where id = :id order by :o`, { id: 1; o: 1 }>>(toBe<"error">())
expectType<Pg<`select id from users where id = :id order by :id`, { id: 1 }>>(toBe<"error">())
expectType<Pg<`select id from users where name = :n limit :n`, { n: "a" }>>(toBe<"retry loop">())
expectType<Pg<`select id from users where name = :n limit :l offset :o`, { n: "a"; l: 1; o: 2 }>>(toBe<"in place">())
expectType<Lt<`select id from users where name = :n limit :l offset :o`, { n: "a"; l: 1; o: 2 }>>(toBe<"in place">())
expectType<Pg<`select id from users limit :l`, { l: 1 }>>(toBe<"in place">())
expectType<Pg<`select id from users limit :l + 1`, { l: 1 }>>(toBe<"retry loop">())
expectType<
	Pg<
		`select users.id from users join posts on posts.user_id = users.id and posts.title = :t where users.age > :age`,
		{ t: "a"; age: 1 }
	>
>(toBe<"in place">())
expectType<
	Pg<
		`select users.name, posts.title from users left join posts on posts.user_id = users.id where users.id = :id`,
		{ id: 1 }
	>
>(toBe<"in place">())
expectType<Pg<`select name from users where name = :n`, { n: "a" }>>(toBe<"in place">())
expectType<
	Pg<`select age, count(*) as c from users where email = :e group by age having count(*) > :min`, { e: "a"; min: 1 }>
>(toBe<"in place">())
expectType<
	Lt<`select age, count(*) as c from users where email = :e group by age having count(*) > :min`, { e: "a"; min: 1 }>
>(toBe<"in place">())
expectType<Pg<`select age from users group by age having age > :min and nosuch = 1`, { min: 1 }>>(toBe<"error">())
expectType<Pg<`select id from users where id in (select user_id from posts where title = :t)`, { t: "a" }>>(
	toBe<"in place">(),
)
expectType<
	Pg<
		`select id from users where id in (select user_id from posts where title = :t) and age = :age`,
		{ t: "a"; age: 1 }
	>
>(toBe<"in place">())
expectType<
	Pg<
		`select id from users where exists (select 1 from posts where posts.user_id = users.id and posts.id = :p)`,
		{ p: 1 }
	>
>(toBe<"in place">())
expectType<
	Pg<`select id, (select count(*) from posts where user_id = :u) as n from users where age = :a`, { u: 1; a: 2 }>
>(toBe<"in place">())
expectType<Pg<`select id, (select :x from posts where user_id = :u limit 1) as n from users`, { u: 1; x: 2 }>>(
	toBe<"error">(),
)
expectType<Lt<`select id, (select :x from posts where user_id = :u limit 1) as n from users`, { u: 1; x: 2 }>>(
	toBe<"error">(),
)
expectType<
	Pg<
		`with p as (select user_id from posts where title = :t) select id from users where id in (select user_id from p) and age > :a`,
		{ t: "a"; a: 1 }
	>
>(toBe<"in place">())
expectType<
	Pg<
		`with p as (select user_id, :v as v from posts where title = :t) select id from users where age > :a`,
		{ t: "a"; a: 1; v: 2 }
	>
>(toBe<"error">())
expectType<Pg<`select id from (select id, age from users where name = :n) as u where u.age > :a`, { n: "a"; a: 1 }>>(
	toBe<"in place">(),
)
expectType<
	Pg<`select id from users where id = :id union all select user_id from posts where title = :t`, { id: 1; t: "a" }>
>(toBe<"in place">())
expectType<Pg<`select id from users where id = :id union all select title from posts where id = :p`, { id: 1; p: 2 }>>(
	toBe<"error">(),
)
expectType<Pg<`select id from users where id = :id; select id from posts where id = :p`, { id: 1; p: 2 }>>(
	toBe<"in place">(),
)
expectType<Lt<`select id from users where id = :id; select id from posts where id = :p`, { id: 1; p: 2 }>>(
	toBe<"error">(),
)
expectType<Pg<`select id from users where id = :id -- and :id\n`, { id: 1 }>>(toBe<"retry loop">())
expectType<Pg<`select id from users where name = ':id' and id = :id`, { id: 1 }>>(toBe<"retry loop">())
expectType<Pg<`select id from users where id = :id and age = :idx`, { id: 1; idx: 2 }>>(toBe<"in place">())
expectType<Pg<`select id from users where id = :id`, { id: 1; extra: 2 }>>(toBe<"retry loop">())
expectType<Pg<`select id from users where id = 1`, { extra: 2 }>>(toBe<"retry loop">())
expectType<Pg<`select id from users where id = :id and :u is null`, { id: 1; u: null }>>(toBe<"error">())
expectType<Lt<`select id from users where id = :id and :u is null`, { id: 1; u: null }>>(toBe<"error">())
expectType<Pg<`select :u from users where id = :id`, { id: 1; u: null }>>(toBe<"error">())
expectType<Pg<`select id from users where id = :missing`, { id: 1 }>>(toBe<"error">())
expectType<Pg<`insert into posts (id, user_id, title) values (:a, :b, :c)`, { a: 1; b: 2; c: "t" }>>(toBe<"in place">())
expectType<Pg<`insert into posts (id, user_id, title) values (:a, :b, :c) returning id, body`, { a: 1; b: 2; c: "t" }>>(
	toBe<"in place">(),
)
expectType<Pg<`insert into posts (id, user_id, title) values (:a, :a, :c)`, { a: 1; c: "t" }>>(toBe<"in place">())
expectType<Pg<`insert into posts (id, user_id, title) values (:a, 'x', :c)`, { a: 1; c: "t" }>>(toBe<"error">())
expectType<Lt<`insert into posts (id, user_id, title) values (:a, 'x', :c)`, { a: 1; c: "t" }>>(toBe<"error">())
expectType<Pg<`insert into posts (id, user_id, title) values (:a, :b, 5)`, { a: 1; b: 2 }>>(toBe<"error">())
expectType<Pg<`insert into posts (id, user_id, title) values (:a, :b + 1, lower(:c))`, { a: 1; b: 2; c: "t" }>>(
	toBe<"in place">(),
)
expectType<
	Pg<
		`insert into posts (id, user_id, title) values (:a, :b, :c), (:d, :e, :f)`,
		{ a: 1; b: 2; c: "t"; d: 3; e: 4; f: "u" }
	>
>(toBe<"in place">())
expectType<
	Pg<`insert into posts (id, user_id, title) values (:a, :b, :c), (:d, :b, :f)`, { a: 1; b: 2; c: "t"; d: 3; f: "u" }>
>(toBe<"in place">())
expectType<
	Pg<`insert into posts (id, user_id, title) values (:a, :b, :c), (:d, :e)`, { a: 1; b: 2; c: "t"; d: 3; e: 4 }>
>(toBe<"error">())
expectType<
	Pg<`insert into posts (id, user_id, title, body) values (:a, :b, :c, :body)`, { a: 1; b: 2; c: "t"; body: null }>
>(toBe<"in place">())
expectType<
	Lt<`insert into posts (id, user_id, title, body) values (:a, :b, :c, :body)`, { a: 1; b: 2; c: "t"; body: null }>
>(toBe<"in place">())
expectType<
	Pg<
		`insert into posts (id, user_id, title) values (:a, :b, :c) on conflict (id) do update set title = :t where posts.user_id = :u`,
		{ a: 1; b: 2; c: "t"; t: "x"; u: 1 }
	>
>(toBe<"in place">())
expectType<
	Pg<
		`insert into posts (id, user_id, title) values (:a, :b, :c) on conflict (id) do update set title = :c`,
		{ a: 1; b: 2; c: "t" }
	>
>(toBe<"in place">())
// CORE-7 (#300): the bare `:t` of an INSERT … SELECT takes the column's type (it was an error)
expectType<Pg<`insert into posts (id, user_id, title) select id, id, :t from users where age > :a`, { t: "x"; a: 1 }>>(
	toBe<"in place">(),
)
expectType<Pg<`update users set name = :n where id = :id`, { n: "a"; id: 1 }>>(toBe<"in place">())
expectType<Pg<`update users set name = :n, age = :a where id = :id returning id, name`, { n: "a"; a: 2; id: 1 }>>(
	toBe<"in place">(),
)
expectType<Pg<`update users set name = :n, email = :n where id = :id`, { n: "a"; id: 1 }>>(toBe<"in place">())
expectType<Lt<`update users set name = :n, email = :n where id = :id`, { n: "a"; id: 1 }>>(toBe<"in place">())
expectType<Pg<`update users set name = :n, age = 'x' where id = :id`, { n: "a"; id: 1 }>>(toBe<"error">())
expectType<Pg<`update users set age = :a + 1, name = lower(:n) where id = :id`, { n: "a"; a: 2; id: 1 }>>(
	toBe<"in place">(),
)
expectType<Pg<`update users set nosuch = :n where id = :id`, { n: "a"; id: 1 }>>(toBe<"error">())
expectType<Pg<`update users set name = :n where nosuch = :id`, { n: "a"; id: 1 }>>(toBe<"error">())
expectType<Pg<`delete from users where id = :id`, { id: 1 }>>(toBe<"in place">())
expectType<Pg<`delete from users where id = :id and name = :n returning id`, { id: 1; n: "a" }>>(toBe<"in place">())
expectType<Lt<`delete from users where id = :id and name = :n returning id`, { id: 1; n: "a" }>>(toBe<"in place">())
expectType<Pg<`delete from users where id = :id or id = :id returning id`, { id: 1 }>>(toBe<"retry loop">())
expectType<Pg<`select id from users where id = any(:ids)`, { ids: [1] }>>(toBe<"in place">())
expectType<Pg<`select id from users where id = $1::integer and name = $2`, [1, "a"]>>(toBe<"in place">())
expectType<Pg<`select id from users where name = $1 || 'x'`, ["a"]>>(toBe<"in place">())
expectType<Pg<`select id from users where id = $1 and age = $10`, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]>>(
	toBe<"retry loop">(),
)
expectType<Pg<`select id from users where id = $2`, [1, 2]>>(toBe<"retry loop">())
expectType<Pg<`select id from users where id = $1`, [1, 2]>>(toBe<"retry loop">())
expectType<Pg<`select id from users where id = $3`, [1, 2]>>(toBe<"error">())
expectType<Pg<`select id from users where id = $1 and name = '$2'`, [1, "a"]>>(toBe<"retry loop">())
expectType<Pg<`select $1 from users`, [1]>>(toBe<"error">())
expectType<Lt<`select id from users where id = ? and name = ?`, [1, "a"]>>(toBe<"in place">())
expectType<Lt<`select id from users where id = ?1 and name = ?2`, [1, "a"]>>(toBe<"in place">())
expectType<Lt<`select id from users where id = ?1 and age = ?1`, [1]>>(toBe<"retry loop">())
expectType<Lt<`select id from users where id = ? and name = ?1`, [1]>>(toBe<"error">())
expectType<Lt<`select id from users where id = ? limit ?`, [1, 2]>>(toBe<"in place">())
expectType<Lt<`insert into posts (id, user_id, title) values (?, ?, ?)`, [1, 2, "t"]>>(toBe<"in place">())
expectType<Lt<`update users set name = ? where id = ?`, ["a", 1]>>(toBe<"in place">())
expectType<Lt<`select id from users where id = @id and name = $name`, { id: 1; name: "a" }>>(toBe<"in place">())
expectType<Lt<`select id from users where id = :id and age = @id`, { id: 1 }>>(toBe<"retry loop">())
expectType<Lt<`select id from users where id = :id and age = $id`, { id: 1 }>>(toBe<"retry loop">())
expectType<Lt<`select id from users where id = ?`, [1, 2]>>(toBe<"retry loop">())
expectType<Pg<`select id from users where case when :a then id = :b else name = :c end`, { a: true; b: 1; c: "x" }>>(
	toBe<"in place">(),
)
expectType<
	Pg<
		`select id from users where (id = :a or (age > :b and name like :c)) and email <> :d`,
		{ a: 1; b: 2; c: "x"; d: "y" }
	>
>(toBe<"in place">())
expectType<Pg<`select id from users where ((id = :a))`, { a: 1 }>>(toBe<"in place">())
expectType<
	Pg<
		`select id from users where id = :a and (select count(*) from posts where user_id = :b) > :c`,
		{ a: 1; b: 2; c: 3 }
	>
>(toBe<"in place">())
expectType<
	Pg<`select id from users where id in (select user_id from posts where title = :t limit :n)`, { t: "a"; n: 1 }>
>(toBe<"in place">())
expectType<
	Lt<`select id from users where id in (select user_id from posts where title = :t limit :n)`, { t: "a"; n: 1 }>
>(toBe<"in place">())
expectType<
	Pg<`select u.id from (select id from users where age > :a limit :n) as u where u.id < :m`, { a: 1; n: 2; m: 3 }>
>(toBe<"in place">())
expectType<Pg<`select id from users where name is not distinct from :n`, { n: "a" }>>(toBe<"retry loop">())
expectType<Pg<`select id from users where name is null and :x is not null`, { x: 1 }>>(toBe<"error">())
expectType<Pg<`select id from users where name = :n and id = 'x'`, { n: "a" }>>(toBe<"error">())
expectType<Pg<`select id from users where name = :n or id = 'x'`, { n: "a" }>>(toBe<"error">())
expectType<
	Pg<
		`select id from users where id = :a and age = :b and name = :c and email = :d and id > :e`,
		{ a: 1; b: 2; c: "x"; d: "y"; e: 3 }
	>
>(toBe<"in place">())
expectType<
	Lt<
		`select id from users where id = :a and age = :b and name = :c and email = :d and id > :e`,
		{ a: 1; b: 2; c: "x"; d: "y"; e: 3 }
	>
>(toBe<"in place">())
expectType<
	Pg<
		`select id from users where id = :a and age = :b and name = :c and email = :d and id > :a`,
		{ a: 1; b: 2; c: "x"; d: "y" }
	>
>(toBe<"retry loop">())
expectType<Pg<`select id from users where age + :a > 3`, { a: 1 }>>(toBe<"in place">())
expectType<Pg<`select id from users where :a + :b > 3`, { a: 1; b: 2 }>>(toBe<"error">())
expectType<Pg<`select id from users where abs(:a) > 3`, { a: 1 }>>(toBe<"error">())
expectType<Pg<`select id from users where coalesce(name, :d) = :v`, { d: "a"; v: "b" }>>(toBe<"in place">())
expectType<Pg<`select id from users where coalesce(:d, name) = 'x'`, { d: "a" }>>(toBe<"in place">())
expectType<Lt<`select id from users where coalesce(:d, name) = 'x'`, { d: "a" }>>(toBe<"in place">())
expectType<
	Pg<
		`select count(*) as c from users where age > :a group by name having count(*) > :b order by 1 limit :l`,
		{ a: 1; b: 2; l: 3 }
	>
>(toBe<"in place">())
expectType<Pg<`select name, count(*) as c from users group by name having name = :n`, { n: "a" }>>(toBe<"in place">())
expectType<
	Pg<
		`select users.id from users left join posts on posts.user_id = users.id and posts.id > :p left join users u2 on u2.id = posts.user_id and u2.name = :n where users.id = :id`,
		{ p: 1; n: "a"; id: 2 }
	>
>(toBe<"in place">())
expectType<Pg<`select users.id from users join posts on posts.user_id = :u`, { u: 1 }>>(toBe<"in place">())
expectType<Pg<`select users.id from users join posts on :flag`, { flag: true }>>(toBe<"in place">())
expectType<Pg<`update users set name = (select title from posts where id = :p) where id = :id`, { p: 1; id: 2 }>>(
	toBe<"in place">(),
)
expectType<Lt<`update users set name = (select title from posts where id = :p) where id = :id`, { p: 1; id: 2 }>>(
	toBe<"in place">(),
)
expectType<
	Pg<`update users set name = :n where id in (select user_id from posts where title = :t)`, { n: "a"; t: "b" }>
>(toBe<"in place">())
expectType<Pg<`update users set age = age + :d where id = :id returning age`, { d: 1; id: 2 }>>(toBe<"in place">())
expectType<Pg<`update users set name = :n`, { n: "a" }>>(toBe<"in place">())
expectType<
	Pg<
		`update users set name = :n, age = :a, email = :e where id = :id and age < :max`,
		{ n: "a"; a: 1; e: "b"; id: 2; max: 3 }
	>
>(toBe<"in place">())
expectType<
	Pg<
		`insert into users (id, email) values (:id, :e) on conflict (id) do update set email = excluded.email where users.age > :a returning id`,
		{ id: 1; e: "a"; a: 2 }
	>
>(toBe<"in place">())
expectType<
	Pg<
		`insert into users (id, email) values (:id, :e) on conflict (id) do update set email = :e2, name = :n`,
		{ id: 1; e: "a"; e2: "b"; n: "c" }
	>
>(toBe<"in place">())
expectType<
	Lt<
		`insert into users (id, email) values (:id, :e) on conflict (id) do update set email = :e2, name = :n`,
		{ id: 1; e: "a"; e2: "b"; n: "c" }
	>
>(toBe<"in place">())
expectType<Pg<`insert into users (id, email) values (:id, :e), (:id2, 5)`, { id: 1; e: "a"; id2: 2 }>>(toBe<"error">())
expectType<
	Pg<
		`insert into users (id, email, name) values (:id, :e, null), (:id2, :e2, :n)`,
		{ id: 1; e: "a"; id2: 2; e2: "b"; n: null }
	>
>(toBe<"in place">())
expectType<Pg<`insert into users (id, email) values (:id, null)`, { id: 1 }>>(toBe<"error">())
expectType<Pg<`insert into users (id, email) values (:id, :e) returning :x as x`, { id: 1; e: "a"; x: 1 }>>(
	toBe<"error">(),
)
expectType<Pg<`delete from users where id in (:a, :b) and name = :n returning id, name`, { a: 1; b: 2; n: "x" }>>(
	toBe<"in place">(),
)
expectType<Pg<`delete from users where id = :id; delete from posts where user_id = :id`, { id: 1 }>>(
	toBe<"retry loop">(),
)
expectType<Lt<`delete from users where id = :id; delete from posts where user_id = :id`, { id: 1 }>>(
	toBe<"retry loop">(),
)
expectType<
	Pg<
		`with a as (select id from users where id = :x), b as (select id from posts where user_id = :y) select a.id from a join b on b.id = a.id where a.id > :z`,
		{ x: 1; y: 2; z: 3 }
	>
>(toBe<"in place">())
expectType<Pg<`with a as (select id from users where id = :x) select id from a where id = :x`, { x: 1 }>>(
	toBe<"retry loop">(),
)
expectType<Pg<`select id from users where id = :x union select id from users where id = :x`, { x: 1 }>>(
	toBe<"retry loop">(),
)
expectType<
	Pg<
		`select id from users where id = :x except select user_id from posts where id > :y order by 1 limit :n`,
		{ x: 1; y: 2; n: 3 }
	>
>(toBe<"in place">())
expectType<Pg<`select id from users where id = :value`, { value: "text" }>>(toBe<"in place">())
expectType<Pg<`select id from users where id = :value`, { value: [1, 2] }>>(toBe<"in place">())
expectType<Lt<`select id from users where id = :value`, { value: [1, 2] }>>(toBe<"in place">())
expectType<Pg<`select id from users where name = :value`, { value: null }>>(toBe<"in place">())
expectType<Pg<`select id from users where id = :ID and name = :id`, { ID: 1; id: "a" }>>(toBe<"in place">())
expectType<Pg<`select id from users where id = :a_b and name = :a`, { a_b: 1; a: "a" }>>(toBe<"in place">())
expectType<Pg<`select id from users where id = $1 and name = $2 and age = $3 limit $4 offset $5`, [1, "a", 2, 3, 4]>>(
	toBe<"in place">(),
)
expectType<Pg<`select id from users where id = $2 and name = $1`, ["a", 1]>>(toBe<"in place">())
expectType<Pg<`select id from users where id = $1::text::integer`, ["1"]>>(toBe<"in place">())
expectType<Pg<`select id from users where name = any($1) and id = $2`, [["a"], 1]>>(toBe<"in place">())
expectType<Pg<`select id from users where id = $1 /* $1 */`, [1]>>(toBe<"retry loop">())
expectType<Pg<`select id::text as t from users where id = :id`, { id: 1 }>>(toBe<"in place">())
expectType<Pg<`select id from users where name = :n::text`, { n: "a" }>>(toBe<"in place">())
expectType<
	Pg<`insert into posts (id, user_id, title) values ($1, $2, $3), ($4, $5, $6) returning id`, [1, 2, "a", 3, 4, "b"]>
>(toBe<"in place">())
expectType<Pg<`insert into posts (id, user_id, title) values ($1, $2, $3), ($1, $2, $3)`, [1, 2, "a"]>>(
	toBe<"retry loop">(),
)
expectType<Pg<`update users set name = $1 where id = $2 returning name`, ["a", 1]>>(toBe<"in place">())
expectType<Pg<`update users set name = $2 where id = $1`, [1, "a"]>>(toBe<"in place">())
expectType<Lt<`select id from users where id = ? and name = ? and age > ? limit ?`, [1, "a", 2, 3]>>(toBe<"in place">())
expectType<Lt<`select id from users where id = ?1 and name = '?'`, [1]>>(toBe<"retry loop">())
expectType<Lt<`select id from users where id = ? and name = '?1'`, [1]>>(toBe<"retry loop">())
expectType<Lt<`select id from users where id = @id and name = @name`, { id: 1; name: "a" }>>(toBe<"in place">())
expectType<Lt<`select id from users where id = $id and name = $id`, { id: 1 }>>(toBe<"error">())
expectType<Lt<`update users set name = ?2 where id = ?1`, [1, "a"]>>(toBe<"in place">())
expectType<Lt<`insert into users (id, email) values (?, ?), (?, ?)`, [1, "a", 2, "b"]>>(toBe<"in place">())
expectType<Lt<`select id from users where id = ? and name = ?`, [1]>>(toBe<"error">())
