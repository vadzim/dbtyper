// JSON-5…JSON-8 (product/json.md, spec 884ea0c; #274): json_agg / json_object_agg, whole-row references, to_json /
// row_to_json / ROW(…), and the union of shapes where values combine (CASE, COALESCE, UNION [ALL]); PGT-31.
import { sqlMigrations, type GetQueryError } from "../../src/core/sql-database.ts"
import type { JsonValue } from "../../src/postgres/postgres-type-map.ts"
import { mockDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

const schema = `create type st as enum ('new', 'paid');
create table users (id integer primary key, name text not null, nick text, born date, created timestamptz not null default now(), balance numeric(12,2), settings jsonb, meta json not null default '{}');
create table orders (id integer primary key, user_id integer not null references users, status st not null, total numeric(10,2), placed timestamptz not null);
create view uv as select id, name from users;`

const db = sqlMigrations({ driver: mockDriver }).apply(schema).database()

type Code<S extends string> = GetQueryError<typeof db, S> extends { __sql_parser_error_code__: infer C } ? C : null
type Message<S extends string> = GetQueryError<typeof db, S> extends { __sql_parser_error__: infer M } ? M : null
type Row<T> = T extends readonly (infer R)[] ? R : never
type IsJson<T> = [T] extends [JsonValue] ? ([JsonValue] extends [T] ? true : false) : false

// Check JSON-5: json_agg / jsonb_agg, nullability per CORE-30
const _a1 = await db.query(`select json_agg(o.id) as ids from orders o`)
expectType<typeof _a1>(toBe<{ ids: readonly number[] | null }[]>())
const _a0 = await db.query(`select o.user_id, json_agg(o.id) as ids from orders o group by o.user_id`)
expectType<typeof _a0>(toBe<{ user_id: number; ids: readonly number[] }[]>())
const _a2 = await db.query(`select o.user_id, json_agg(o.id order by o.id) as ids from orders o group by o.user_id`)
expectType<typeof _a2>(toBe<{ user_id: number; ids: readonly number[] }[]>())
const _a3 = await db.query(
	`select u.id, json_agg(o.id) as ids from users u left join orders o on o.user_id = u.id group by u.id`,
)
expectType<typeof _a3>(toBe<{ id: number; ids: readonly (number | null)[] }[]>())
const _a5 = await db.query(`select coalesce(json_agg(id), '[]') as ids from orders`)
expectType<typeof _a5>(toBe<{ ids: readonly number[] }[]>())
const _a5cast = await db.query(
	`select coalesce(jsonb_agg(id), '[]'::jsonb) as a, coalesce(json_agg(id), '[]'::json) as b from orders`,
)
expectType<typeof _a5cast>(toBe<{ a: readonly number[]; b: readonly number[] }[]>())
const _a6 = await db.query(`select jsonb_object_agg(name, born) as m from users`)
expectType<typeof _a6>(toBe<{ m: { [key: string]: string | null } | null }[]>())
// JSON-5: DISTINCT, ORDER BY with directions, NULLS, several terms; an unknown column in ORDER BY is 2300; OVER and FILTER
const _a7 = await db.query(
	`select jsonb_agg(distinct o.status order by o.status desc nulls last, o.id) as s, json_agg(o.id order by o.id asc) filter (where o.total > 1) as f from orders o`,
)
expectType<typeof _a7>(toBe<{ s: readonly ("new" | "paid")[] | null; f: readonly number[] | null }[]>())
expectType<Code<`select json_agg(o.id order by o.nope) as ids from orders o`>>(toBe<2307>())
const _a8 = await db.query(`select json_agg(o.id) over (partition by o.user_id) as ids from orders o`)
expectType<typeof _a8>(toBe<{ ids: readonly number[] | null }[]>())
const _a9 = await db.query(
	`select json_object_agg(u.name, json_build_object('id', u.id)) as m from users u group by u.id`,
)
expectType<typeof _a9>(toBe<{ m: { [key: string]: { id: number } } }[]>())
// an aggregate nested in a JSON-building call is grouped too (CORE-30): non-null under a qualifying GROUP BY
const _a10 = await db.query(
	`select o.user_id, json_build_object('ids', json_agg(o.id), 'n', count(*)) as j from orders o group by o.user_id`,
)
expectType<typeof _a10>(toBe<{ user_id: number; j: { ids: readonly number[]; n: number } }[]>())
const _a12 = await db.query(
	`select o.user_id, max(o.total) as t, json_build_object('ids', json_agg(o.id)) as j from orders o group by o.user_id`,
)
expectType<typeof _a12>(toBe<{ user_id: number; t: string | null; j: { ids: readonly number[] } }[]>())
const _a11 = await db.query(`select json_build_object('ids', json_agg(o.id)) as j from orders o`)
expectType<typeof _a11>(toBe<{ j: { ids: readonly number[] | null } }[]>())

// Check JSON-6: whole rows
const _b1 = await db.query(`select to_json(u) as j from users u`)
type UserRow = Row<typeof _b1>["j"]
expectType<Omit<UserRow, "settings" | "meta">>(
	toBe<{
		id: number
		name: string
		nick: string | null
		born: string | null
		created: string
		balance: number | null
	}>(),
)
expectType<IsJson<UserRow["settings" | "meta"]>>(toBe<true>())
const _b2 = await db.query(`select json_agg(x) as xs from (select id, name from users) x`)
expectType<typeof _b2>(toBe<{ xs: readonly { id: number; name: string }[] | null }[]>())
const _b3 = await db.query(`select u.id, row_to_json(o.*) as r from users u left join orders o on o.user_id = u.id`)
expectType<typeof _b3>(
	toBe<
		{
			id: number
			r: { id: number; user_id: number; status: "new" | "paid"; total: number | null; placed: string } | null
		}[]
	>(),
)
expectType<Code<`select u as x from users u`>>(toBe<2300>())
// JSON-6: a view, a CTE, json_build_object('user', u), json_agg over an optional side, `u.*` in the call
const _b4 = await db.query(`select json_build_object('user', v, 'n', 1) as j from uv v`)
expectType<typeof _b4>(toBe<{ j: { user: { id: number; name: string }; n: number } }[]>())
const _b5 = await db.query(
	`with c as (select id, nick from users) select json_agg(c) as xs, to_jsonb(max(c.id)) as y from c group by c.id`,
)
expectType<typeof _b5>(toBe<{ xs: readonly { id: number; nick: string | null }[]; y: number }[]>())
const _b6 = await db.query(
	`select u.id, json_agg(o) as os from users u left join orders o on o.user_id = u.id group by u.id`,
)
expectType<Row<typeof _b6>["os"][number]>(
	toBe<{
		id: number
		user_id: number
		status: "new" | "paid"
		total: number | null
		placed: string
	} | null>(),
)
// a column of the same name wins over the row, and a call without JSON never reads a row
expectType<Code<`select upper(u) as x from users u`>>(toBe<2300>())
expectType<Code<`select to_json(zz) as x from users u`>>(toBe<2300>())
expectType<Code<`select json_build_object('a', nick.*) as x from users u`>>(toBe<3405>())

// Check JSON-7: to_json, to_jsonb, row_to_json, ROW(…)
const _c1 = await db.query(
	`select to_json(nick) as a, to_jsonb(created) as b, to_json(balance) as c, row_to_json(u) as d, row_to_json(u, true) as e, row_to_json(row(id, name)) as f from users u`,
)
expectType<Omit<Row<typeof _c1>, "d" | "e">>(
	toBe<{ a: string | null; b: string; c: number | null; f: { f1: number; f2: string } }>(),
)
expectType<Omit<Row<typeof _c1>["d" | "e"], "settings" | "meta">>(toBe<Omit<UserRow, "settings" | "meta">>())
expectType<IsJson<Row<typeof _c1>["d" | "e"]["settings" | "meta"]>>(toBe<true>())
const _c2 = await db.query(
	`select to_json(array[1, 2]) as a, to_json('x'::text) as b, to_json(null) as c, to_jsonb(settings) as d, to_json(status) as e, to_json(json_build_object('a', 1)) as f from orders cross join users`,
)
expectType<Omit<Row<typeof _c2>, "d">>(
	toBe<{
		a: readonly number[]
		b: string
		c: null
		e: "new" | "paid"
		f: { a: number }
	}>(),
)
expectType<IsJson<Row<typeof _c2>["d"]>>(toBe<true>())
const _c3 = await db.query(`select json_build_object('r', row(1, 'a', null), 's', (1, 2)) as j`)
expectType<typeof _c3>(toBe<{ j: { r: { f1: number; f2: "a"; f3: null }; s: { f1: number; f2: number } } }[]>())

// Check JSON-8: CASE, COALESCE, UNION [ALL]
const _d1 = await db.query(
	`select case when id > 0 then json_build_object('a', 1) else json_build_object('b', 'x') end as j from users`,
)
expectType<typeof _d1>(toBe<{ j: { a: number } | { b: "x" } }[]>())
const _d2 = await db.query(`select coalesce(settings, jsonb_build_object('a', 1)) as j from users`)
expectType<IsJson<Row<typeof _d2>["j"]>>(toBe<true>())
const _d3 = await db.query(
	`select coalesce(jsonb_build_object('a', 1), jsonb_build_object('b', 'x'), null) as j, case when true then json_build_object('a', 1) when false then json_build_object('b', 2) end as k from users`,
)
expectType<typeof _d3>(toBe<{ j: { a: number } | { b: "x" }; k: { a: number } | { b: number } | null }[]>())
expectType<Code<`select meta from users union select meta from users`>>(toBe<3409>())
expectType<Message<`select meta from users union select meta from users`>>(
	toBe<"Incompatible types in UNION for column meta (json has no equality operator, use UNION ALL or jsonb)">(),
)
expectType<Code<`select meta from users intersect select meta from users`>>(toBe<3409>())
expectType<Code<`select meta from users except select meta from users`>>(toBe<3409>())
const _d4 = await db.query(`select meta from users union all select meta from users`)
expectType<IsJson<Row<typeof _d4>["meta"]>>(toBe<true>())
const _d5 = await db.query(`select settings from users union select settings from users`)
expectType<IsJson<Row<typeof _d5>["settings"]>>(toBe<true>())
const _d6 = await db.query(
	`select json_build_object('a', 1) as j union all select json_build_object('b', 'x') union all select json_build_object('a', 2)`,
)
expectType<typeof _d6>(toBe<{ j: { a: number } | { b: "x" } }[]>())
const _d7 = await db.query(`select json_build_object('a', 1) as j union all select meta from users`)
expectType<IsJson<Row<typeof _d7>["j"]>>(toBe<true>())
const _d8 = await db.query(`select jsonb_build_object('a', 1) as j union select jsonb_build_object('b', 'x')`)
expectType<typeof _d8>(toBe<{ j: { a: number } | { b: "x" } }[]>())
