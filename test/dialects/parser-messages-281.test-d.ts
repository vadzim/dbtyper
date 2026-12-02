// #281: messages that say what to do (UX-6: the error names the problem). A bad `JOIN … USING (…)` list names a
// column, not a CTE (CORE-9); a word SQLite reserves as a column name says to quote it (SQLT-27, #253); `ALTER TABLE
// [IF EXISTS] ONLY` (PGT-19) and a typed literal before COLLATE / AT TIME ZONE (PGT-30) still parse.
import { sqlMigrations, type GetApplyError, type GetQueryError } from "../../src/core/sql-database.ts"
import type { DbtyperError } from "../../src/dbtyper-error.ts"
import { mockDriver, sqliteMockDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

type Err<E> = E extends DbtyperError<infer C, infer M> ? [C, M] : E

const db = sqlMigrations({ driver: mockDriver })
	.apply(
		`create table a (id int primary key, x int);
		 create table b (id int primary key);
		 alter table only a add column y int;
		 alter table if exists only a add column z int;`,
	)
	.database()
expectType<Err<GetQueryError<typeof db, `select a.id from a join b using (1)`>>>(
	toBe<[1206, "Expected column name in JOIN … USING (…)"]>(),
)
const _yz = await db.query(`select y, z, timestamp '2020-01-01' collate "C" as t from a`)
expectType<typeof _yz>(toBe<{ y: number | null; z: number | null; t: Date }[]>())

// SQLite: `index` is no column name there
const _lite = sqlMigrations({ driver: sqliteMockDriver })
type LiteErr<S extends string> = Err<GetApplyError<typeof _lite, S>>
expectType<LiteErr<`create table t (index integer);`>>(
	toBe<[1227, '`index` is a reserved word in SQLite; quote it to use it as a name: "index"']>(),
)
const _quoted = await _lite.apply(`create table t ("index" integer);`).database().query(`select "index" from t`)
expectType<typeof _quoted>(toBe<{ index: number | null }[]>())
