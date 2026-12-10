// #335 (SQLT-36, SQLT-49, SQLT-10): a parameter as the path of SQLite's `->` / `->>` is a text path, label or integer
// index (`number | bigint | string`); the compared value follows the `->>` result (any storage class). Was 2405.
import { sqlMigrations, type GetQueryError } from "../../src/core/sql-database.ts"
import type { QueryParamTypes } from "../test-utils/query-param-types.ts"
import { sqliteDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

const db = sqlMigrations({ driver: sqliteDriver })
	.apply(`create table checkpoints (id integer primary key, metadata blob not null, nick text);`)
	.database()

// Check SQLT-36: the trial's query types without a cast on the key
expectType<GetQueryError<typeof db, `select * from checkpoints where CAST(metadata AS TEXT) ->> ? = ?`, ["k", "v"]>>(
	toBe<null>(),
)
expectType<QueryParamTypes<typeof db, `select id from checkpoints where CAST(metadata AS TEXT) ->> ? = ?`, ["k", 1]>>(
	toBe<[string | number | bigint, string | number | bigint | Uint8Array]>(),
)

// SQLT-36: `->` with a named parameter, and one parameter in both operators
expectType<QueryParamTypes<typeof db, `select nick -> :p as a, nick ->> :p as b from checkpoints`, { p: "x" }>>(
	toBe<{ p: string | number | bigint }>(),
)
// SQLT-49: results keep their rows (`->` TEXT nullable, `->>` any storage class nullable)
const _r = await db.query(`select nick -> ? as a, nick ->> ? as b from checkpoints`, ["a", 0])
expectType<typeof _r>(toBe<{ a: string | null; b: string | number | Uint8Array | null }[]>())
