// #318 (PGT-45): current_setting(name, missing_ok) returns NULL for a missing setting when missing_ok is true
// (https://www.postgresql.org/docs/current/functions-admin.html#FUNCTIONS-ADMIN-SET); the one-argument form throws.
import { sqlMigrations } from "../../src/core/sql-database.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"
import { mockDriver } from "../test-utils/test-databases.ts"

const db = sqlMigrations({ driver: mockDriver }).apply(`create table t (name text not null, nick text);`).database()

// PGT-45: one argument → non-null text (an absent setting is an error)
const _one = await db.query(`select current_setting('app.tenant') as cs`)
expectType<typeof _one>(toBe<{ cs: string }[]>())

// PGT-45: with missing_ok → nullable
const _two = await db.query(`select current_setting('app.tenant', true) as cs`)
expectType<typeof _two>(toBe<{ cs: string | null }[]>())

// PGT-45: a nullable name is nullable in both forms
const _nick = await db.query(`select current_setting(nick) as a, current_setting(name, true) as b from t`)
expectType<typeof _nick>(toBe<{ a: string | null; b: string | null }[]>())

// PGT-45, CORE-6: the parameters are text and boolean
const _p = await db.query(`select current_setting(:n, :ok) as cs`, { n: "app.tenant", ok: true })
expectType<typeof _p>(toBe<{ cs: string | null }[]>())
