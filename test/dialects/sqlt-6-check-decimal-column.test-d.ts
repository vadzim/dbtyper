// Check SQLT-6 (spec main): column `d` (decimal(10,2) not null, NUMERIC affinity) is `number | string` (SQLT-7);
// the Check said `number` until the spec answered SPEC-Q SQLT-6.
import { sqlMigrations } from "../../src/core/sql-database.ts"
import { sqliteDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

const db = sqlMigrations({ driver: sqliteDriver })
	.apply(
		`create table t (a bigint not null, b varchar(10) not null, c double precision not null, d decimal(10,2) not null, e blob not null, f not null)`,
	)
	.database()
const _t = await db.query(`select a, b, c, d, e, f from t`)
expectType<typeof _t>(
	toBe<
		Array<{ a: number; b: string; c: number; d: number | string; e: Uint8Array; f: number | string | Uint8Array }>
	>(),
)
