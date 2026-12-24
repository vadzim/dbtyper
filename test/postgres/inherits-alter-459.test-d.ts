// PGT-73 (#459): parent ALTERs reach grandchildren too, keep the child's own nullability, and a rename keeps the
// child's own column its own (a later DROP on the parent spares it, and so its own children keep it).
import { sqlMigrations } from "../../src/core/sql-database.ts"
import { mockDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

const _chain = sqlMigrations({ driver: mockDriver })
	.apply(`create table a (id int, n text);`)
	.apply(`create table b (n text not null) inherits (a);`)
	.apply(`create table c (x int) inherits (b);`)

// ✅ SUCCESS: PGT-73 ADD COLUMN on the grandparent reaches the grandchild
const _added = await _chain
	.apply(`alter table a add column src text, add column k int;`)
	.database()
	.query(`select src, k from c`)
expectType<typeof _added>(toBe<Array<{ src: string | null; k: number | null }>>())

// ✅ SUCCESS: PGT-73 ALTER TYPE keeps the child's NOT NULL
const _typed = await _chain.apply(`alter table a alter column n type int;`).database().query(`select n from b`)
expectType<typeof _typed>(toBe<Array<{ n: number }>>())

// ✅ SUCCESS: PGT-73 rename, then drop: `b` declared `n`, so it keeps it, and `c` keeps it from `b`; `id` leaves both
const _db = _chain
	.apply(`alter table a rename column n to m;`)
	.apply(`alter table a drop column m, drop column id;`)
	.database()
const _m = await _db.query(`select * from c`)
expectType<typeof _m>(toBe<Array<{ m: string; x: number | null }>>())
// @ts-expect-error PGT-73: `id` was inherited
await _db.query(`select id from b`)

// ✅ SUCCESS: PGT-73 a table without INHERITS children is unchanged by its own ALTER
const _solo = await _chain.apply(`alter table c add column y int;`).database().query(`select * from c`)
expectType<typeof _solo>(toBe<Array<{ id: number | null; n: string; x: number | null; y: number | null }>>())

// ✅ SUCCESS: PGT-73 a column another parent still has stays in the child after one parent drops it
const _two = sqlMigrations({ driver: mockDriver })
	.apply(`create table p (a int, b int); create table q (a int); create table pq (z int) inherits (p, q);`)
	.apply(`alter table p drop column a, drop column b;`)
	.database()
const _pq = await _two.query(`select * from pq`)
expectType<typeof _pq>(toBe<Array<{ a: number | null; z: number | null }>>())
