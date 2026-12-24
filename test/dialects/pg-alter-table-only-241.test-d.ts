// #241: `ALTER TABLE [IF EXISTS] ONLY t …` acts on `t` as without ONLY (ONLY only stops recursion to inheritance
// children, which dbtyper does not model); pg_dump writes every constraint this way. SQLite has no ONLY (DSEL-5).
import { sqlMigrations, type GetApplyError } from "../../src/core/sql-database.ts"
import { mockDriver, sqliteMockDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"
import type { ErrorCode } from "../test-utils/error-test-utils.ts"

const db = sqlMigrations({ driver: mockDriver })
	.apply(
		`create table t (id int primary key);
		 alter table only t add column extra text;
		 alter table only public.t add constraint t_extra_check check (extra <> '');
		 alter table if exists only t add column more int not null default 0;
		 alter table if exists only missing add column x int;`,
	)
	.database()
const _rows = await db.query(`select id, extra, more from t`)
expectType<typeof _rows>(toBe<Array<{ id: number; extra: string | null; more: number }>>())

// DSEL-5: SQLite has no ALTER TABLE ONLY
const _lite = sqlMigrations({ driver: sqliteMockDriver }).apply(`create table t (id integer primary key);`)
type Code<S extends string> = ErrorCode<GetApplyError<typeof _lite, S>>
expectType<Code<`alter table only t add column extra text;`>>(toBe<1900>())
