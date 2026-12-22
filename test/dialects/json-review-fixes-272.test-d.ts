// JSON-1, JSON-5, JSON-8, JSON-10, JSON-12, JSON-14, UX-7 (product/json.md, spec 884ea0c; review of #272): an
// index-signature key is nullable, VALUES and recursive UNION ALL over json are no 3409, a COALESCE text literal
// other than '[]' is JsonValue, a declaration follows the column by name across renames, JSON-1 type rows.
import { sqlMigrations, jsonType, type GetQueryError, type JsonText } from "../../src/core/sql-database.ts"
import type { JsonValue } from "../../src/postgres/postgres-type-map.ts"
import { mockDriver, sqliteDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"
import type { DataBaseAsync } from "../../src/core/sql-database.ts"
import type { ErrorCode } from "../test-utils/error-test-utils.ts"

type Row<T> = T extends readonly (infer R)[] ? R : never
type IsJson<T> = [T] extends [JsonValue] ? ([JsonValue] extends [T] ? true : false) : false
type Code<D extends DataBaseAsync<any, any>, S extends string> = ErrorCode<GetQueryError<D, S>>

// JSON-12: a key read through an index signature may be absent, so it is nullable (declared and nested)
type Doc = { [k: string]: number }
type Nested = { g: Record<string, number>; n: number }
const pg = sqlMigrations({
	driver: mockDriver,
	jsonTypes: {
		"t.doc": jsonType<Doc>(),
		"t.nest": jsonType<Nested>(),
		"t.mixed": jsonType<{ a: number; [k: string]: number }>(),
	},
})
	.apply(
		`create table t (doc jsonb not null, nest jsonb not null, mixed jsonb not null);
create table users (id integer primary key, meta json, settings jsonb, sm smallint not null, r real not null, dp double precision not null, ts timestamp not null, tm time not null, iv interval not null, u uuid not null);
create table orders (id integer primary key)`,
	)
	.database()
const _i1 = await pg.query(`select doc->'zz' as a, doc->>'zz' as b from t`)
expectType<typeof _i1>(toBe<{ a: number | null; b: string | null }[]>())
const _i2 = await pg.query(`select nest->'g'->'zzz' as a, nest->'g'->>'zzz' as b, nest->'n' as n from t`)
expectType<typeof _i2>(toBe<{ a: number | null; b: string | null; n: number }[]>())
// JSON-12: a property declared next to an index signature is not optional
const _i3 = await pg.query(`select mixed->'a' as a, mixed->'other' as o from t`)
expectType<typeof _i3>(toBe<{ a: number; o: number | null }[]>())

// JSON-14: the same on SQLite
const sq = sqlMigrations({
	driver: sqliteDriver,
	jsonTypes: { "t.doc": jsonType<Doc>(), "t.nest": jsonType<Nested>() },
})
	.apply(`create table t (doc json not null, nest json not null)`)
	.database()
const _s1 = await sq.query(`select doc -> 'zz' as a, doc ->> 'zz' as b, nest -> 'g' -> 'zzz' as c from t`)
expectType<typeof _s1>(toBe<{ a: JsonText<number> | null; b: number | null; c: JsonText<number> | null }[]>())

// UX-7 / JSON-8: VALUES with several json rows is UNION ALL, not a 3409; the shapes unite
const _v1 = await pg.query(`with v(j) as (values ('{}'::json), ('[]'::json)) select j from v`)
expectType<typeof _v1>(toBe<{ j: {} | readonly [] }[]>())
// (a VALUES statement at top level is skipped, not typed: DECISIONS "Lists as data")
const _v2 = await pg.query(
	`with v as (values (json_build_object('a', 1)), (json_build_object('b', 1))) select column1 from v`,
)
expectType<typeof _v2>(toBe<{ column1: { a: number } | { b: number } }[]>())

// UX-7 / JSON-8: a recursive CTE with UNION ALL over json is typed; UNION without ALL is still 3409
const _r1 = await pg.query(
	`with recursive r as (select meta as j from users union all select j from r) select j from r`,
)
expectType<IsJson<Row<typeof _r1>["j"]>>(toBe<true>())
expectType<Code<typeof pg, `with recursive r as (select meta as j from users union select j from r) select j from r`>>(
	toBe<3409>(),
)

// JSON-5 / JSON-8: only the literal '[]' vanishes into an array in COALESCE; any other literal is JsonValue
const _c1 = await pg.query(
	`select coalesce(json_agg(id), '{}') as a, coalesce(json_agg(id), '[1]') as b, coalesce(json_agg(id), '"x"') as c from orders`,
)
expectType<IsJson<Row<typeof _c1>["a"]>>(toBe<true>())
expectType<IsJson<Row<typeof _c1>["b"]>>(toBe<true>())
expectType<IsJson<Row<typeof _c1>["c"]>>(toBe<true>())
const _c2 = await pg.query(`select coalesce(nest, '{"z":1}') as a from t`)
expectType<IsJson<Row<typeof _c2>["a"]>>(toBe<true>())
const _c3 = await pg.query(
	`select coalesce(json_agg(id), '[]') as a, coalesce(jsonb_agg(id), '[]'::jsonb) as b from orders`,
)
expectType<typeof _c3>(toBe<{ a: readonly number[]; b: readonly number[] }[]>())
const _c4 = await pg.query(`select coalesce(jsonb_build_array(), '[]'::jsonb) as a`)
expectType<typeof _c4>(toBe<{ a: readonly [] }[]>())

// JSON-10: the declaration follows the column by name: a renamed column loses it, the column renamed to the key gets it
type X = { x: number }
const rn = sqlMigrations({ driver: mockDriver, jsonTypes: { "t.a": jsonType<X>() } })
	.apply(`create table t (a jsonb, b jsonb)`)
	.apply(`alter table t rename column a to z; alter table t rename column b to a`)
	.database()
const _n1 = await rn.query(`select z, a from t`)
expectType<IsJson<Row<typeof _n1>["z"]>>(toBe<true>())
expectType<Row<typeof _n1>["a"]>(toBe<X | null>())
// JSON-10: SQLite, the same rename
const rs = sqlMigrations({ driver: sqliteDriver, jsonTypes: { "t.a": jsonType<X>() } })
	.apply(`create table t (a json, b json)`)
	.apply(`alter table t rename column a to z; alter table t rename column b to a`)
	.database()
const _n2 = await rs.query(`select z, a from t`)
expectType<typeof _n2>(toBe<{ z: string | null; a: JsonText<X> | null }[]>())

// JSON-1: more SQL types as PostgreSQL writes them into JSON
const _t1 = await pg.query(
	`select json_build_object('sm', sm, 'r', r, 'dp', dp, 'ts', ts, 'tm', tm, 'iv', iv, 'u', u) as o from users`,
)
expectType<typeof _t1>(
	toBe<{ o: { sm: number; r: number; dp: number; ts: string; tm: string; iv: string; u: string } }[]>(),
)
// JSON-10: a renamed table loses the declarations of its columns; a new table under the old name gets them
const rt = sqlMigrations({ driver: mockDriver, jsonTypes: { "t.a": jsonType<X>() } })
	.apply(`create table t (a jsonb not null)`)
	.apply(`alter table t rename to u; create table t (a jsonb not null)`)
	.database()
const _n3 = await rt.query(`select u.a as ua, t.a as ta from u cross join t`)
expectType<IsJson<Row<typeof _n3>["ua"]>>(toBe<true>())
expectType<Row<typeof _n3>["ta"]>(toBe<X>())
