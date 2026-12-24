// DSEL-8 Check (#453): `createDriver({ dialect: "sqlite", … })` passed to `sqlMigrations` types its chain as SQLite;
// the same driver object without `dialect` is a compile error at the `sqlMigrations` call.
import { createDriver, sqlMigrations } from "../../src/core/sql-database.ts"
import type { GetApplyError } from "../../src/core/sql-database.ts"
import { expectType, toBe, type Matches } from "../test-utils/type-test-utils.ts"
import { type ErrorCode } from "../test-utils/error-test-utils.ts"

type WithDialect = { dialect: "sqlite"; scalarTypes: { integer: number; text: string }; syntax: "named-params" }
type WithoutDialect = { scalarTypes: { integer: number; text: string }; syntax: "named-params" }
const withDialect = createDriver<WithDialect>({ query: async () => [] })
const _withoutDialect = createDriver<WithoutDialect>({ query: async () => [] })

// DSEL-8: the driver with `dialect: "sqlite"` is accepted by `sqlMigrations`
expectType<Matches<{ driver: typeof withDialect }, Parameters<typeof sqlMigrations<typeof withDialect>>[0]>>(
	toBe<true>(),
)
// DSEL-8: the same driver without `dialect` is not accepted: its call is a compile error
expectType<Matches<{ driver: typeof _withoutDialect }, Parameters<typeof sqlMigrations<typeof _withoutDialect>>[0]>>(
	toBe<false>(),
)

// DSEL-8: the chain is typed as SQLite: a PostgreSQL-only statement is a SQLite dialect error (DSEL-7)
const migrations = sqlMigrations({ driver: withDialect })
expectType<ErrorCode<GetApplyError<typeof migrations, `create sequence s;`>>>(toBe<1900>())
const db = migrations.apply(`create table t (id integer not null, name text);`).database()
const _rows = await db.query(`select id from t`)
expectType<typeof _rows>(toBe<Array<{ id: number }>>())
