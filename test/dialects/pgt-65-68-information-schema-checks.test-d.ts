// Check lines PGT-65, PGT-66, PGT-67, PGT-68 of verification/postgres.md (spec 39badc3), written from the Checks.
import { sqlMigrations, type GetApplyError, type GetQueryError } from "../../src/core/sql-database.ts"
import type { DbtyperError } from "../../src/dbtyper-error.ts"
import { postgresSqlDriver } from "../../src/postgres/index.ts"
import type { QueryParamTypes } from "../test-utils/query-param-types.ts"
import { mockDriver, sqliteDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

type Code<E> = E extends DbtyperError<infer C, string> ? C : E

const empty = sqlMigrations({ driver: mockDriver }).database()
const m = sqlMigrations({ driver: mockDriver }).apply(`create table users (id int)`)
const db = m.database()

// PGT-65
const _t = await empty.query(`select table_name, table_type from information_schema.tables`)
expectType<typeof _t>(toBe<{ table_name: string; table_type: string }[]>())
const _c = await empty.query(`select ordinal_position, is_nullable from information_schema.columns`)
expectType<typeof _c>(toBe<{ ordinal_position: number; is_nullable: string }[]>())
const _s = await empty.query(`select * from information_schema.schemata`)
expectType<typeof _s>(
	toBe<
		{
			catalog_name: string
			schema_name: string
			schema_owner: string
			default_character_set_catalog: string | null
			default_character_set_schema: string | null
			default_character_set_name: string | null
			sql_path: string | null
		}[]
	>(),
)
const pg = sqlMigrations({ driver: postgresSqlDriver({ sql: undefined as never }) }).database()
expectType<
	QueryParamTypes<
		typeof pg,
		`select 1 as a from information_schema.tables where table_schema = $1 and table_name = $2`,
		[string, string]
	>
>(toBe<[string, string]>())
const _p = await pg.query(`select 1 as a from information_schema.tables where table_schema = $1 and table_name = $2`, [
	"public",
	"t",
])
expectType<typeof _p>(toBe<{ a: number }[]>())
expectType<Code<GetQueryError<typeof empty, `select * from tables`>>>(toBe<2200>())
const _lite = sqlMigrations({ driver: sqliteDriver }).database()
expectType<Code<GetQueryError<typeof _lite, `select name from information_schema.tables`>>>(toBe<2207>())

// PGT-66
const _c2 = await empty.query(
	`select column_default, character_maximum_length, identity_cycle from information_schema.columns`,
)
expectType<typeof _c2>(
	toBe<{ column_default: string | null; character_maximum_length: number | null; identity_cycle: string | null }[]>(),
)
const _t2 = await empty.query(
	`select table_catalog, user_defined_type_name, commit_action from information_schema.tables`,
)
expectType<typeof _t2>(
	toBe<{ table_catalog: string; user_defined_type_name: string | null; commit_action: string | null }[]>(),
)

// PGT-66 (property): all 63 columns (12 in tables, 44 in columns, 7 in schemata); `null` is in a column's type
// exactly when the column is not one of the non-null columns PGT-66 lists.
type HasNull<T> = null extends T ? true : false
// tables: 12
const _ht1 = await empty.query(`select table_catalog from information_schema.tables`)
expectType<HasNull<(typeof _ht1)[number]["table_catalog"]>>(toBe<false>())
const _ht2 = await empty.query(`select table_schema from information_schema.tables`)
expectType<HasNull<(typeof _ht2)[number]["table_schema"]>>(toBe<false>())
const _ht3 = await empty.query(`select table_name from information_schema.tables`)
expectType<HasNull<(typeof _ht3)[number]["table_name"]>>(toBe<false>())
const _ht4 = await empty.query(`select table_type from information_schema.tables`)
expectType<HasNull<(typeof _ht4)[number]["table_type"]>>(toBe<false>())
const _ht5 = await empty.query(`select self_referencing_column_name from information_schema.tables`)
expectType<HasNull<(typeof _ht5)[number]["self_referencing_column_name"]>>(toBe<true>())
const _ht6 = await empty.query(`select reference_generation from information_schema.tables`)
expectType<HasNull<(typeof _ht6)[number]["reference_generation"]>>(toBe<true>())
const _ht7 = await empty.query(`select user_defined_type_catalog from information_schema.tables`)
expectType<HasNull<(typeof _ht7)[number]["user_defined_type_catalog"]>>(toBe<true>())
const _ht8 = await empty.query(`select user_defined_type_schema from information_schema.tables`)
expectType<HasNull<(typeof _ht8)[number]["user_defined_type_schema"]>>(toBe<true>())
const _ht9 = await empty.query(`select user_defined_type_name from information_schema.tables`)
expectType<HasNull<(typeof _ht9)[number]["user_defined_type_name"]>>(toBe<true>())
const _ht10 = await empty.query(`select is_insertable_into from information_schema.tables`)
expectType<HasNull<(typeof _ht10)[number]["is_insertable_into"]>>(toBe<false>())
const _ht11 = await empty.query(`select is_typed from information_schema.tables`)
expectType<HasNull<(typeof _ht11)[number]["is_typed"]>>(toBe<false>())
const _ht12 = await empty.query(`select commit_action from information_schema.tables`)
expectType<HasNull<(typeof _ht12)[number]["commit_action"]>>(toBe<true>())
// columns: 44
const _hc13 = await empty.query(`select table_catalog from information_schema.columns`)
expectType<HasNull<(typeof _hc13)[number]["table_catalog"]>>(toBe<false>())
const _hc14 = await empty.query(`select table_schema from information_schema.columns`)
expectType<HasNull<(typeof _hc14)[number]["table_schema"]>>(toBe<false>())
const _hc15 = await empty.query(`select table_name from information_schema.columns`)
expectType<HasNull<(typeof _hc15)[number]["table_name"]>>(toBe<false>())
const _hc16 = await empty.query(`select column_name from information_schema.columns`)
expectType<HasNull<(typeof _hc16)[number]["column_name"]>>(toBe<false>())
const _hc17 = await empty.query(`select ordinal_position from information_schema.columns`)
expectType<HasNull<(typeof _hc17)[number]["ordinal_position"]>>(toBe<false>())
const _hc18 = await empty.query(`select column_default from information_schema.columns`)
expectType<HasNull<(typeof _hc18)[number]["column_default"]>>(toBe<true>())
const _hc19 = await empty.query(`select is_nullable from information_schema.columns`)
expectType<HasNull<(typeof _hc19)[number]["is_nullable"]>>(toBe<false>())
const _hc20 = await empty.query(`select data_type from information_schema.columns`)
expectType<HasNull<(typeof _hc20)[number]["data_type"]>>(toBe<false>())
const _hc21 = await empty.query(`select character_maximum_length from information_schema.columns`)
expectType<HasNull<(typeof _hc21)[number]["character_maximum_length"]>>(toBe<true>())
const _hc22 = await empty.query(`select character_octet_length from information_schema.columns`)
expectType<HasNull<(typeof _hc22)[number]["character_octet_length"]>>(toBe<true>())
const _hc23 = await empty.query(`select numeric_precision from information_schema.columns`)
expectType<HasNull<(typeof _hc23)[number]["numeric_precision"]>>(toBe<true>())
const _hc24 = await empty.query(`select numeric_precision_radix from information_schema.columns`)
expectType<HasNull<(typeof _hc24)[number]["numeric_precision_radix"]>>(toBe<true>())
const _hc25 = await empty.query(`select numeric_scale from information_schema.columns`)
expectType<HasNull<(typeof _hc25)[number]["numeric_scale"]>>(toBe<true>())
const _hc26 = await empty.query(`select datetime_precision from information_schema.columns`)
expectType<HasNull<(typeof _hc26)[number]["datetime_precision"]>>(toBe<true>())
const _hc27 = await empty.query(`select interval_type from information_schema.columns`)
expectType<HasNull<(typeof _hc27)[number]["interval_type"]>>(toBe<true>())
const _hc28 = await empty.query(`select interval_precision from information_schema.columns`)
expectType<HasNull<(typeof _hc28)[number]["interval_precision"]>>(toBe<true>())
const _hc29 = await empty.query(`select character_set_catalog from information_schema.columns`)
expectType<HasNull<(typeof _hc29)[number]["character_set_catalog"]>>(toBe<true>())
const _hc30 = await empty.query(`select character_set_schema from information_schema.columns`)
expectType<HasNull<(typeof _hc30)[number]["character_set_schema"]>>(toBe<true>())
const _hc31 = await empty.query(`select character_set_name from information_schema.columns`)
expectType<HasNull<(typeof _hc31)[number]["character_set_name"]>>(toBe<true>())
const _hc32 = await empty.query(`select collation_catalog from information_schema.columns`)
expectType<HasNull<(typeof _hc32)[number]["collation_catalog"]>>(toBe<true>())
const _hc33 = await empty.query(`select collation_schema from information_schema.columns`)
expectType<HasNull<(typeof _hc33)[number]["collation_schema"]>>(toBe<true>())
const _hc34 = await empty.query(`select collation_name from information_schema.columns`)
expectType<HasNull<(typeof _hc34)[number]["collation_name"]>>(toBe<true>())
const _hc35 = await empty.query(`select domain_catalog from information_schema.columns`)
expectType<HasNull<(typeof _hc35)[number]["domain_catalog"]>>(toBe<true>())
const _hc36 = await empty.query(`select domain_schema from information_schema.columns`)
expectType<HasNull<(typeof _hc36)[number]["domain_schema"]>>(toBe<true>())
const _hc37 = await empty.query(`select domain_name from information_schema.columns`)
expectType<HasNull<(typeof _hc37)[number]["domain_name"]>>(toBe<true>())
const _hc38 = await empty.query(`select udt_catalog from information_schema.columns`)
expectType<HasNull<(typeof _hc38)[number]["udt_catalog"]>>(toBe<false>())
const _hc39 = await empty.query(`select udt_schema from information_schema.columns`)
expectType<HasNull<(typeof _hc39)[number]["udt_schema"]>>(toBe<false>())
const _hc40 = await empty.query(`select udt_name from information_schema.columns`)
expectType<HasNull<(typeof _hc40)[number]["udt_name"]>>(toBe<false>())
const _hc41 = await empty.query(`select scope_catalog from information_schema.columns`)
expectType<HasNull<(typeof _hc41)[number]["scope_catalog"]>>(toBe<true>())
const _hc42 = await empty.query(`select scope_schema from information_schema.columns`)
expectType<HasNull<(typeof _hc42)[number]["scope_schema"]>>(toBe<true>())
const _hc43 = await empty.query(`select scope_name from information_schema.columns`)
expectType<HasNull<(typeof _hc43)[number]["scope_name"]>>(toBe<true>())
const _hc44 = await empty.query(`select maximum_cardinality from information_schema.columns`)
expectType<HasNull<(typeof _hc44)[number]["maximum_cardinality"]>>(toBe<true>())
const _hc45 = await empty.query(`select dtd_identifier from information_schema.columns`)
expectType<HasNull<(typeof _hc45)[number]["dtd_identifier"]>>(toBe<false>())
const _hc46 = await empty.query(`select is_self_referencing from information_schema.columns`)
expectType<HasNull<(typeof _hc46)[number]["is_self_referencing"]>>(toBe<false>())
const _hc47 = await empty.query(`select is_identity from information_schema.columns`)
expectType<HasNull<(typeof _hc47)[number]["is_identity"]>>(toBe<false>())
const _hc48 = await empty.query(`select identity_generation from information_schema.columns`)
expectType<HasNull<(typeof _hc48)[number]["identity_generation"]>>(toBe<true>())
const _hc49 = await empty.query(`select identity_start from information_schema.columns`)
expectType<HasNull<(typeof _hc49)[number]["identity_start"]>>(toBe<true>())
const _hc50 = await empty.query(`select identity_increment from information_schema.columns`)
expectType<HasNull<(typeof _hc50)[number]["identity_increment"]>>(toBe<true>())
const _hc51 = await empty.query(`select identity_maximum from information_schema.columns`)
expectType<HasNull<(typeof _hc51)[number]["identity_maximum"]>>(toBe<true>())
const _hc52 = await empty.query(`select identity_minimum from information_schema.columns`)
expectType<HasNull<(typeof _hc52)[number]["identity_minimum"]>>(toBe<true>())
const _hc53 = await empty.query(`select identity_cycle from information_schema.columns`)
expectType<HasNull<(typeof _hc53)[number]["identity_cycle"]>>(toBe<true>())
const _hc54 = await empty.query(`select is_generated from information_schema.columns`)
expectType<HasNull<(typeof _hc54)[number]["is_generated"]>>(toBe<false>())
const _hc55 = await empty.query(`select generation_expression from information_schema.columns`)
expectType<HasNull<(typeof _hc55)[number]["generation_expression"]>>(toBe<true>())
const _hc56 = await empty.query(`select is_updatable from information_schema.columns`)
expectType<HasNull<(typeof _hc56)[number]["is_updatable"]>>(toBe<false>())
// schemata: 7
const _hs57 = await empty.query(`select catalog_name from information_schema.schemata`)
expectType<HasNull<(typeof _hs57)[number]["catalog_name"]>>(toBe<false>())
const _hs58 = await empty.query(`select schema_name from information_schema.schemata`)
expectType<HasNull<(typeof _hs58)[number]["schema_name"]>>(toBe<false>())
const _hs59 = await empty.query(`select schema_owner from information_schema.schemata`)
expectType<HasNull<(typeof _hs59)[number]["schema_owner"]>>(toBe<false>())
const _hs60 = await empty.query(`select default_character_set_catalog from information_schema.schemata`)
expectType<HasNull<(typeof _hs60)[number]["default_character_set_catalog"]>>(toBe<true>())
const _hs61 = await empty.query(`select default_character_set_schema from information_schema.schemata`)
expectType<HasNull<(typeof _hs61)[number]["default_character_set_schema"]>>(toBe<true>())
const _hs62 = await empty.query(`select default_character_set_name from information_schema.schemata`)
expectType<HasNull<(typeof _hs62)[number]["default_character_set_name"]>>(toBe<true>())
const _hs63 = await empty.query(`select sql_path from information_schema.schemata`)
expectType<HasNull<(typeof _hs63)[number]["sql_path"]>>(toBe<true>())

// PGT-67: the views are static
const _g = await db.query(`select column_name from information_schema.columns where table_name = 'ghost'`)
expectType<typeof _g>(toBe<{ column_name: string }[]>())
const _s1 = await empty.query(`select table_name from information_schema.tables`)
expectType<typeof _s1>(toBe<{ table_name: string }[]>())
const _s2 = await sqlMigrations({ driver: mockDriver })
	.apply(`create table a (x int); create view b as select x from a`)
	.database()
	.query(`select table_name from information_schema.tables`)
expectType<typeof _s2>(toBe<{ table_name: string }[]>())

// PGT-68: the schema is built in and read-only
type ReadOnly = DbtyperError<3649, "information_schema is built in and read-only">
expectType<Code<GetApplyError<typeof m, `create schema information_schema`>>>(toBe<3200>())
expectType<GetApplyError<typeof m, `create schema if not exists information_schema`>>(toBe<null>())
expectType<GetApplyError<typeof m, `create index i on information_schema.tables (table_name)`>>(toBe<null>())
expectType<Code<GetApplyError<typeof m, `create table t (x text references information_schema.tables (table_name))`>>>(
	toBe<2214>(),
)
expectType<GetApplyError<typeof m, `create table information_schema.t (id int)`>>(toBe<ReadOnly>())
expectType<GetApplyError<typeof m, `drop schema information_schema`>>(toBe<ReadOnly>())
expectType<GetQueryError<typeof db, `delete from information_schema.tables`>>(toBe<ReadOnly>())
expectType<Code<GetQueryError<typeof db, `select * from information_schema.views`>>>(toBe<2200>())
