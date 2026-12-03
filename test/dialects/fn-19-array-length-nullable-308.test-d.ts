// #308 (FN-19, FN-Q2 for now A, PGT-32): PostgreSQL gives NULL for array_length('{}'::int[], 1), for a dimension the
// array lacks, and for array_upper / array_lower / array_ndims / array_dims of an empty array; cardinality('{}') is 0.
import { sqlMigrations } from "../../src/core/sql-database.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"
import { mockDriver } from "../test-utils/test-databases.ts"

const db = sqlMigrations({ driver: mockDriver })
	.apply(`create table items (id integer not null, tags text[] not null, nums integer[]);`)
	.database()

// FN-19, FN-Q2: array_length is nullable even for a NOT NULL array
const _len = await db.query(
	`select array_length(tags, 1) as a, array_length('{}'::int[], 1) as b, array_length(array_append(tags, 'x'), 1) as c from items`,
)
expectType<typeof _len>(toBe<{ a: number | null; b: number | null; c: number | null }[]>())

// PGT-32: cardinality of a NOT NULL array is never null (0 for an empty one); null only for a null array
const _card = await db.query(`select cardinality(tags) as a, cardinality(nums) as b from items`)
expectType<typeof _card>(toBe<{ a: number; b: number | null }[]>())

// #308: array_upper, array_lower, array_ndims, array_dims are NULL for an empty array
const _bounds = await db.query(
	`select array_upper(tags, 1) as u, array_lower(tags, 1) as l, array_ndims(tags) as n, array_dims(tags) as d from items`,
)
expectType<typeof _bounds>(toBe<{ u: number | null; l: number | null; n: number | null; d: string | null }[]>())
