// CORE-9, SEL-18, CORE-24, CORE-25 (#317): in `a RIGHT | FULL JOIN b USING (id)` the qualified `a.id` is a column of the optional
// side (NULL for every row of `b` without a match), while the merged unqualified `id` keeps CORE-9's nullability.
import { sqlMigrations } from "../../src/core/sql-database.ts"
import { mockDriver, sqliteMockDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

const ddl = `create table a (id integer primary key, name text not null);
	create table b (id integer primary key, title text not null);
	create table c (id integer primary key, note text not null);`

const pg = sqlMigrations({ driver: mockDriver }).apply(ddl).database()
const lite = sqlMigrations({ driver: sqliteMockDriver }).apply(ddl).database()

// SEL-18: the left side of RIGHT is optional, a.id included; the merged id follows b (CORE-9)
const _r = await pg.query(`select id, a.id as aid, a.name as an, b.title as bt from a right join b using (id)`)
expectType<typeof _r>(toBe<Array<{ id: number; aid: number | null; an: string | null; bt: string }>>())
const _rl = await lite.query(`select id, a.id as aid, a.name as an, b.title as bt from a right join b using (id)`)
expectType<typeof _rl>(toBe<Array<{ id: number; aid: number | null; an: string | null; bt: string }>>())

// SEL-18: both sides of FULL are optional; CORE-9: the merged id is non-null (non-null on one side)
const _f = await pg.query(`select id, a.id as aid, b.id as bid from a full join b using (id)`)
expectType<typeof _f>(toBe<Array<{ id: number; aid: number | null; bid: number | null }>>())
const _fl = await lite.query(`select id, a.id as aid, b.id as bid from a full join b using (id)`)
expectType<typeof _fl>(toBe<Array<{ id: number; aid: number | null; bid: number | null }>>())

// SEL-18 with the schema-qualified form and `a.*`
const _q = await pg.query(`select public.a.id as aid from a right join b using (id)`)
expectType<typeof _q>(toBe<Array<{ aid: number | null }>>())
const _s = await pg.query(`select a.* from a right join b using (id)`)
expectType<typeof _s>(toBe<Array<{ id: number | null; name: string | null }>>())

// LEFT and INNER stay as they were: a.id is a.id, b.id is optional in LEFT
const _l = await pg.query(`select id, a.id as aid, b.id as bid from a left join b using (id)`)
expectType<typeof _l>(toBe<Array<{ id: number; aid: number; bid: number | null }>>())
const _i = await pg.query(`select id, a.id as aid, b.id as bid from a join b using (id)`)
expectType<typeof _i>(toBe<Array<{ id: number; aid: number; bid: number }>>())

// CORE-9 chained: the merged id of the first join is the left column of the second
const _c = await pg.query(
	`select id, a.id as aid, b.id as bid, c.id as cid from a right join b using (id) left join c using (id)`,
)
expectType<typeof _c>(toBe<Array<{ id: number; aid: number | null; bid: number; cid: number | null }>>())
const _c2 = await pg.query(`select id, a.id as aid from a join b using (id) right join c using (id)`)
expectType<typeof _c2>(toBe<Array<{ id: number; aid: number | null }>>())

// CORE-25: an inner USING join narrows the merged id, not a.id of an earlier outer join (still NULL for unmatched b)
const _ci = await pg.query(`select id, a.id as aid from a right join b using (id) join c using (id)`)
expectType<typeof _ci>(toBe<Array<{ id: number; aid: number | null }>>())
const _cil = await lite.query(`select id, a.id as aid from a full join b using (id) join c using (id)`)
expectType<typeof _cil>(toBe<Array<{ id: number; aid: number | null }>>())

// CORE-24: a WHERE on the merged id narrows it, not a.id (a.id is still NULL for unmatched rows of b)
const _w = await pg.query(`select id, a.id as aid from a full join b using (id) where id is not null`)
expectType<typeof _w>(toBe<Array<{ id: number; aid: number | null }>>())
const _wa = await pg.query(`select a.id as aid from a right join b using (id) where a.id is not null`)
expectType<typeof _wa>(toBe<Array<{ aid: number }>>())

// NATURAL JOIN is the same rule
const _n = await pg.query(`select id, a.id as aid from a natural right join c`)
expectType<typeof _n>(toBe<Array<{ id: number; aid: number | null }>>())
