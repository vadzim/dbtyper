// #239: PGT-21 a skipped `CREATE TRIGGER … AFTER INSERT OR UPDATE|DELETE|TRUNCATE` is no SQLite `INSERT OR` (DSEL-6):
// only `INSERT OR <conflict action>` is the SQLite-only phrase.
import { sqlMigrations, type GetApplyError } from "../../src/core/sql-database.ts"
import { mockDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"
import type { ErrorCode } from "../test-utils/error-test-utils.ts"

const base = sqlMigrations({ driver: mockDriver }).apply(`create table t (id int primary key);`)

// PGT-21: the trigger statements are skipped, no error
const _trg = base
	.apply(
		`create trigger a after insert or delete on t for each row execute function f();
		 create trigger b before insert or update on t for each row execute function f();
		 create trigger c after insert or update or delete or truncate on t execute function f();
		 create trigger d after update or insert on t for each row execute function f();`,
	)
	.database()
const _rows = await _trg.query(`select id from t`)
expectType<typeof _rows>(toBe<Array<{ id: number }>>())

// DSEL-6: every SQLite conflict action after INSERT OR is still the SQLite-only error
type Code<S extends string> = ErrorCode<GetApplyError<typeof base, S>>
expectType<Code<`insert or abort into t (id) values (1);`>>(toBe<1901>())
expectType<Code<`insert or fail into t (id) values (1);`>>(toBe<1901>())
expectType<Code<`insert or rollback into t (id) values (1);`>>(toBe<1901>())
expectType<Code<`insert or replace into t (id) values (1);`>>(toBe<1901>())
expectType<Code<`insert or ignore into t (id) values (1);`>>(toBe<1901>())
