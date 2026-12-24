// FN-56, PGT-26, PGT-30, PGT-52 (spec PR #42, #299): ARRAY(subquery) with one column (3104), a data-modifying CTE
// without RETURNING (cannot be read: 2200), extract(field FROM source), and the further built-ins with grouping()
// (3419). The Check lines of verification/functions.md and postgres.md.
import { sqlMigrations, type GetQueryError } from "../../src/core/sql-database.ts"
import { mockDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

type Code<E> = E extends { __sql_parser_error_code__: infer C } ? C : E

const db = sqlMigrations({ driver: mockDriver })
	.apply(
		`create table users (id integer primary key, name text not null, created timestamptz not null, born date, roles text[] not null);
create table u (id integer primary key, code text not null);`,
	)
	.database()
type Err<S extends string> = Code<GetQueryError<typeof db, S>>

// --- FN-56 ---------------------------------------------------------------------------------------------------------
const _names = await db.query(`select array(select name from users order by id) as names`)
expectType<typeof _names>(toBe<{ names: readonly string[] }[]>())
const _empty = await db.query(`select array(select id from users where false)`)
expectType<typeof _empty>(toBe<{ array: readonly number[] }[]>())
const _dim = await db.query(`select array(select roles from users limit 1) as r`)
expectType<typeof _dim>(toBe<{ r: readonly (readonly string[])[] }[]>())
const _nullable = await db.query(`select array(select born from users) as b`)
expectType<typeof _nullable>(toBe<{ b: readonly (Date | null)[] }[]>())
expectType<Err<`select array(select id, name from users) as x`>>(toBe<3104>())
expectType<Err<`select array(select * from users) as x`>>(toBe<3104>())
expectType<Err<`select (select id, name from users limit 1) as x`>>(toBe<3100>())

// --- PGT-26 --------------------------------------------------------------------------------------------------------
const _ins = await db.query(
	`with x as (insert into u (id, code) values (1, 'a') returning id, code) select id, code from x`,
)
expectType<typeof _ins>(toBe<{ id: number; code: string }[]>())
const _upd = await db.query(`with x as (update u set code = 'b' returning id, code) select id, code from x`)
expectType<typeof _upd>(toBe<{ id: number; code: string }[]>())
const _del = await db.query(`with x as (delete from u returning id) select id from x`)
expectType<typeof _del>(toBe<{ id: number }[]>())
const _noRet = await db.query(`with x as (insert into u (id, code) values (1, 'a')) select 1 as a`)
expectType<typeof _noRet>(toBe<{ a: number }[]>())
// no WHERE, USING, an alias and ON CONFLICT inside the CTE
const _delAll = await db.query(`with d as (delete from u) select 1 as a`)
expectType<typeof _delAll>(toBe<{ a: number }[]>())
const _delAlias = await db.query(`with d as (delete from u as x) select 1 as a`)
expectType<typeof _delAlias>(toBe<{ a: number }[]>())
const _updAll = await db.query(`with d as (update u set code = 'x') select 1 as a`)
expectType<typeof _updAll>(toBe<{ a: number }[]>())
const _insSel = await db.query(`with d as (insert into u (id, code) select id, name from users) select 1 as a`)
expectType<typeof _insSel>(toBe<{ a: number }[]>())
const _insConflict = await db.query(
	`with d as (insert into u (id, code) values (1, 'a') on conflict do nothing) select 1 as a`,
)
expectType<typeof _insConflict>(toBe<{ a: number }[]>())
// reading it is 2200; with RETURNING it is readable
expectType<Err<`with d as (delete from u where id = 1) select * from d`>>(toBe<2200>())
expectType<Err<`with d as (delete from u) select * from d`>>(toBe<2200>())
expectType<Err<`with d as (update u set code = 'x') select id from d`>>(toBe<2200>())
expectType<Err<`with d as (insert into u (id, code) values (1, 'a')) select * from d`>>(toBe<2200>())
expectType<Err<`with d as (insert into u (id, code) select id, name from users) select 1 from users join d on true`>>(
	toBe<2200>(),
)
const _readable = await db.query(`with d as (delete from u where id = 1 returning id) select * from d`)
expectType<typeof _readable>(toBe<{ id: number }[]>())

// --- PGT-30 --------------------------------------------------------------------------------------------------------
const _extract = await db.query(`select extract(year from created) as y from users`)
expectType<typeof _extract>(toBe<{ y: string }[]>())
const _extract2 = await db.query(
	`select extract(epoch from created) as e, extract('year' from born) as y, date_part('year', created) as d from users`,
)
expectType<typeof _extract2>(toBe<{ e: string; y: string | null; d: number }[]>())
expectType<Err<`select extract(1 from created) from users`>>(toBe<1007>())

// --- PGT-52 --------------------------------------------------------------------------------------------------------
const _misc = await db.query(
	`select localtimestamp as t, starts_with(name, 'a') as s, hashtext(name) as h, pg_notify('ch', name) as n from users`,
)
expectType<typeof _misc>(toBe<{ t: Date; s: boolean; h: number; n: string }[]>())
const _local = await db.query(`select localtime as a, localtime(3) as b, localtimestamp(2) as c from users`)
expectType<typeof _local>(toBe<{ a: string; b: string; c: Date }[]>())
const _ts = await db.query(`select to_tsvector('english', name) @@ to_tsquery('english', :q) as m from users`, {
	q: "a",
})
expectType<typeof _ts>(toBe<{ m: boolean }[]>())
// @ts-expect-error :q is a string
await db.query(`select to_tsvector('english', name) @@ to_tsquery('english', :q) as m from users`, { q: 1 })
const _tsAll = await db.query(
	`select to_tsvector(name) as a, plainto_tsquery(name) as b, phraseto_tsquery('english', name) as c, websearch_to_tsquery(name) as d from users`,
)
expectType<typeof _tsAll>(toBe<{ a: string; b: string; c: string; d: string }[]>())
const _size = await db.query(`select pg_size_pretty(pg_database_size(current_database())) as size`)
expectType<typeof _size>(toBe<{ size: string }[]>())
const _grouping = await db.query(`select name, grouping(name) as g from users group by name`)
expectType<typeof _grouping>(toBe<{ name: string; g: number }[]>())
const _grouping2 = await db.query(`select name, id, grouping(id, name) as g from users group by 1, 2`)
expectType<typeof _grouping2>(toBe<{ name: string; id: number; g: number }[]>())
expectType<Err<`select grouping(id) from users group by name`>>(toBe<3419>())
expectType<Err<`select name, grouping(name, id) from users group by name`>>(toBe<3419>())
const _never = await db.query(`select pg_notify('ch', null) as n`)
expectType<typeof _never>(toBe<{ n: string }[]>())
// extension functions are not built-ins (FN-36 declares them)
expectType<Err<`select crypt(name, gen_salt('bf')) from users`>>(toBe<3619>())
