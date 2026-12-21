// JSON-1…JSON-4 (product/json.md, spec 884ea0c; #273): the structural JSON type of json_build_object /
// json_build_array / array_to_json, values inside JSON typed as PostgreSQL writes them, the shape flowing through
// subqueries, CTEs, views, UNION ALL and casts; PGT-11 / PGT-Q1: JsonValue when no shape is known.
import { sqlMigrations, type GetQueryError } from "../../src/core/sql-database.ts"
import type { DbtyperError } from "../../src/dbtyper-error.ts"
import type { JsonValue } from "../../src/postgres/postgres-type-map.ts"
import { postgresSqlDriver } from "../../src/postgres/index.ts"
import { mockDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

const schema = `create type st as enum ('new', 'paid');
create table users (id integer primary key, name text not null, nick text, born date, created timestamptz not null default now(), balance numeric(12,2), settings jsonb, meta json not null default '{}');
create table orders (id integer primary key, user_id integer not null references users, status st not null, total numeric(10,2), placed timestamptz not null);
create domain pos as integer;
create table d (p pos not null, tags text[] not null, m int[][]);
create view v as select json_build_object('n', name) as j from users;`

const db = sqlMigrations({ driver: mockDriver }).apply(schema).database()

type Code<S extends string> = GetQueryError<typeof db, S> extends { __sql_parser_error_code__: infer C } ? C : null
type Message<S extends string> = GetQueryError<typeof db, S> extends { __sql_parser_error__: infer M } ? M : null

// Check JSON-1: every SQL type as PostgreSQL writes it into JSON
const _j1 = await db.query(
	`select json_build_object('id', id, 'balance', balance, 'born', born, 'created', created, 'tags', array['a'], 'ok', true, 'raw', name::bytea, 'kind', 'user', 'n', 2.5, 'o', 1259::oid, 'big', id::bigint::text) as o from users`,
)
expectType<typeof _j1>(
	toBe<
		{
			o: {
				id: number
				balance: number | null
				born: string | null
				created: string
				tags: readonly string[]
				ok: boolean
				raw: string
				kind: "user"
				n: number
				o: string
				big: string
			}
		}[]
	>(),
)
// JSON-1: count and bigint are numbers inside JSON, also with the driver's `{ bigint: true }` (PGT-4)
const _j1agg = await db.query(`select json_build_object('n', count(*), 'm', max(id::bigint)) as o from users`)
expectType<typeof _j1agg>(toBe<{ o: { n: number; m: number | null } }[]>())
declare const pgClient: Parameters<typeof postgresSqlDriver>[0]["sql"]
const bigDb = sqlMigrations({ driver: postgresSqlDriver({ sql: pgClient, bigint: true }) })
	.apply(schema)
	.database()
const _j1big = await bigDb.query(`select json_build_object('n', count(*), 'm', max(id::bigint)) as o from users`)
expectType<typeof _j1big>(toBe<{ o: { n: number; m: number | null } }[]>())
const _j1limit = await db.query(`select json_build_object('v', 9007199254740993::bigint) as o`)
expectType<typeof _j1limit>(toBe<{ o: { v: number } }[]>())
// JSON-1: enums, domains, nested arrays, NULL, an embedded json value (its own type, JSON-2) and an untyped one
const _j1more = await db.query(
	`select json_build_object('s', o.status, 'p', d.p, 'm', d.m, 'z', null, 'j', json_build_array(1), 'meta', u.meta, 'set', u.settings) as o
	 from orders o join users u on u.id = o.user_id cross join d`,
)
type Row<T> = T extends readonly (infer R)[] ? R : never
type IsJson<T> = [T] extends [JsonValue] ? ([JsonValue] extends [T] ? true : false) : false
expectType<Omit<Row<typeof _j1more>["o"], "meta" | "set">>(
	toBe<{
		s: "new" | "paid"
		p: number
		m: readonly (readonly number[])[] | null
		z: null
		j: readonly [number]
	}>(),
)
expectType<IsJson<Row<typeof _j1more>["o"]["meta" | "set"]>>(toBe<true>())

// Check JSON-2: undeclared columns stay JsonValue (PGT-11); the shape flows through a CTE, UNION ALL, a view and a cast
const _j2col = await db.query(`select settings from users`)
expectType<IsJson<Row<typeof _j2col>["settings"]>>(toBe<true>()) // JsonValue | null is JsonValue
const _j2cte = await db.query(
	`with x as (select json_build_object('a', 1) as j) select j from x union all select json_build_object('a', 2)`,
)
expectType<typeof _j2cte>(toBe<{ j: { a: number } }[]>())
const _j2view = await db.query(`select j from v`)
expectType<typeof _j2view>(toBe<{ j: { n: string } }[]>())
const _j2cast = await db.query(`select json_build_object('a', 1)::jsonb as j`)
expectType<typeof _j2cast>(toBe<{ j: { a: number } }[]>())
const _j2sub = await db.query(`select s.j from (select jsonb_build_object('a', nick) as j from users) s`)
expectType<typeof _j2sub>(toBe<{ j: { a: string | null } }[]>())
const _j2text = await db.query(`select json_build_object('a', 1)::text as t`)
expectType<typeof _j2text>(toBe<{ t: string }[]>())

// Check JSON-3: object types, a repeated key, `{}`, non-literal keys, VARIADIC, the errors
const _j3 = await db.query(`select json_build_object('status', o.status, 'total', o.total) as s from orders o`)
expectType<typeof _j3>(toBe<{ s: { status: "new" | "paid"; total: number | null } }[]>())
const _j3rep = await db.query(`select jsonb_build_object('a', 1, 'a', 'x') as o`)
expectType<typeof _j3rep>(toBe<{ o: { a: "x" } }[]>())
const _j3empty = await db.query(`select json_build_object() as o`)
expectType<typeof _j3empty>(toBe<{ o: {} }[]>())
const _j3key = await db.query(`select json_build_object(name, 1) as o from users`)
expectType<IsJson<Row<typeof _j3key>["o"][string]>>(toBe<true>())
expectType<IsJson<Row<typeof _j3key>["o"]>>(toBe<false>())
const _j3var = await db.query(
	`select json_build_object(variadic array['a', 'b']) as o, json_build_array(VARIADIC array[1, 2]) as p`,
)
expectType<IsJson<Row<typeof _j3var>["o" | "p"]>>(toBe<true>())
const _j3varCol = await db.query(`select json_build_array(variadic tags) as a from d`)
expectType<IsJson<Row<typeof _j3varCol>["a"]>>(toBe<true>())
expectType<Code<`select json_build_object('a', 1, 'b') as o`>>(toBe<3630>())
expectType<Message<`select json_build_object('a', 1, 'b') as o`>>(
	toBe<"json_build_object takes key/value pairs; got 3 arguments">(),
)
expectType<Message<`select JSONB_BUILD_OBJECT('a') as o`>>(
	toBe<"jsonb_build_object takes key/value pairs; got 1 argument">(),
)
expectType<Code<`select json_build_object(null, 1) as o`>>(toBe<3631>())
expectType<Message<`select json_build_object('a', 1, null, 1) as o`>>(toBe<"json_build_object key must not be NULL">())
expectType<GetQueryError<typeof db, `select json_build_object('a', $1) as o`, [null]>>(
	toBe<DbtyperError<2405, "cannot infer the type of parameter $1; use CAST($1 AS …)">>(),
)
const _j3param = await db.query(`select json_build_object('a', $1::int) as o`, [1])
expectType<typeof _j3param>(toBe<{ o: { a: number } }[]>())
// a column named `variadic` is still a column
const vdb = sqlMigrations({ driver: mockDriver }).apply(`create table w ("variadic" int not null)`).database()
const _j3col = await vdb.query(`select json_build_array("variadic", 1) as a from w`)
expectType<typeof _j3col>(toBe<{ a: readonly [number, number] }[]>())

// Check JSON-4: tuples and array_to_json
const _j4 = await db.query(
	`select json_build_array(1, 'x', null) as a, array_to_json(array[1, 2]) as b, jsonb_build_array() as c`,
)
expectType<typeof _j4>(toBe<{ a: readonly [number, "x", null]; b: readonly number[]; c: readonly [] }[]>())
const _j4null = await db.query(`select array_to_json(m) as a, array_to_json(tags) as b from d`)
expectType<typeof _j4null>(toBe<{ a: readonly (readonly number[])[] | null; b: readonly string[] }[]>())
