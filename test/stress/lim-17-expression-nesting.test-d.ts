// Check LIM-17 (verification/limits.md, spec e89af0a): an expression with 8 nested parentheses over an integer column → typed;
// 9 levels → dbtyper:5020; the same for 9 nested calls abs(abs(…(a)…)) and for a mix of parentheses, calls and CASE 9 deep;
// `abs(a) + abs(b) + …` (20 sibling calls) → typed; in both dialects. Skipped until #446 is implemented.
import { sqlMigrations, type GetQueryError } from "../../src/core/sql-database.ts"
import { mockDriver, sqliteDriver } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"
import type { ErrorCode, ErrorMessage } from "../test-utils/error-test-utils.ts"

const pg = sqlMigrations({ driver: mockDriver })
	.apply(`create table t (a integer not null, b integer not null);`)
	.database()

// Check LIM-17 (pg): 8 nested parentheses
const _pgParen8 = await pg.query(`select ((((((((a)))))))) as x from t`)
expectType<typeof _pgParen8>(toBe<{ x: number }[]>())

// Check LIM-17 (pg): 9 nested parentheses → dbtyper:5020
const _pgParen9 = `select (((((((((a))))))))) as x from t`
expectType<ErrorCode<GetQueryError<typeof pg, typeof _pgParen9>>>(toBe<5020>())
expectType<ErrorMessage<GetQueryError<typeof pg, typeof _pgParen9>>>(
	toBe<"Parentheses, function calls and CASE are nested more than 8 levels deep; simplify the expression or split the query">(),
)

// Check LIM-17 (pg): 8 nested calls
const _pgAbs8 = await pg.query(`select abs(abs(abs(abs(abs(abs(abs(abs(a)))))))) as x from t`)
expectType<typeof _pgAbs8>(toBe<{ x: number }[]>())

// Check LIM-17 (pg): 9 nested calls → dbtyper:5020
const _pgAbs9 = `select abs(abs(abs(abs(abs(abs(abs(abs(abs(a))))))))) as x from t`
expectType<ErrorCode<GetQueryError<typeof pg, typeof _pgAbs9>>>(toBe<5020>())
expectType<ErrorMessage<GetQueryError<typeof pg, typeof _pgAbs9>>>(
	toBe<"Parentheses, function calls and CASE are nested more than 8 levels deep; simplify the expression or split the query">(),
)

// Check LIM-17 (pg): parentheses, calls and CASE 8 deep
const _pgMix8 = await pg.query(
	`select abs((case when a > 0 then abs((case when a > 0 then abs((a)) else 0 end)) else 0 end)) as x from t`,
)
expectType<typeof _pgMix8>(toBe<{ x: number }[]>())

// Check LIM-17 (pg): parentheses, calls and CASE 9 deep → dbtyper:5020
const _pgMix9 = `select case when a > 0 then abs((case when a > 0 then abs((case when a > 0 then abs((a)) else 0 end)) else 0 end)) else 0 end as x from t`
expectType<ErrorCode<GetQueryError<typeof pg, typeof _pgMix9>>>(toBe<5020>())
expectType<ErrorMessage<GetQueryError<typeof pg, typeof _pgMix9>>>(
	toBe<"Parentheses, function calls and CASE are nested more than 8 levels deep; simplify the expression or split the query">(),
)

// Check LIM-17 (pg): 20 sibling calls abs(a) + abs(b) + …
const _pgSiblings = await pg.query(
	`select abs(a) + abs(b) + abs(a) + abs(b) + abs(a) + abs(b) + abs(a) + abs(b) + abs(a) + abs(b) + abs(a) + abs(b) + abs(a) + abs(b) + abs(a) + abs(b) + abs(a) + abs(b) + abs(a) + abs(b) as x from t`,
)
expectType<typeof _pgSiblings>(toBe<{ x: number }[]>())

const sqlite = sqlMigrations({ driver: sqliteDriver })
	.apply(`create table t (a integer not null, b integer not null);`)
	.database()

// Check LIM-17 (sqlite): 8 nested parentheses
const _sqliteParen8 = await sqlite.query(`select ((((((((a)))))))) as x from t`)
expectType<typeof _sqliteParen8>(toBe<{ x: number }[]>())

// Check LIM-17 (sqlite): 9 nested parentheses → dbtyper:5020
const _sqliteParen9 = `select (((((((((a))))))))) as x from t`
expectType<ErrorCode<GetQueryError<typeof sqlite, typeof _sqliteParen9>>>(toBe<5020>())
expectType<ErrorMessage<GetQueryError<typeof sqlite, typeof _sqliteParen9>>>(
	toBe<"Parentheses, function calls and CASE are nested more than 8 levels deep; simplify the expression or split the query">(),
)

// Check LIM-17 (sqlite): 8 nested calls
const _sqliteAbs8 = await sqlite.query(`select abs(abs(abs(abs(abs(abs(abs(abs(a)))))))) as x from t`)
expectType<typeof _sqliteAbs8>(toBe<{ x: number }[]>())

// Check LIM-17 (sqlite): 9 nested calls → dbtyper:5020
const _sqliteAbs9 = `select abs(abs(abs(abs(abs(abs(abs(abs(abs(a))))))))) as x from t`
expectType<ErrorCode<GetQueryError<typeof sqlite, typeof _sqliteAbs9>>>(toBe<5020>())
expectType<ErrorMessage<GetQueryError<typeof sqlite, typeof _sqliteAbs9>>>(
	toBe<"Parentheses, function calls and CASE are nested more than 8 levels deep; simplify the expression or split the query">(),
)

// Check LIM-17 (sqlite): parentheses, calls and CASE 8 deep
const _sqliteMix8 = await sqlite.query(
	`select abs((case when a > 0 then abs((case when a > 0 then abs((a)) else 0 end)) else 0 end)) as x from t`,
)
expectType<typeof _sqliteMix8>(toBe<{ x: number }[]>())

// Check LIM-17 (sqlite): parentheses, calls and CASE 9 deep → dbtyper:5020
const _sqliteMix9 = `select case when a > 0 then abs((case when a > 0 then abs((case when a > 0 then abs((a)) else 0 end)) else 0 end)) else 0 end as x from t`
expectType<ErrorCode<GetQueryError<typeof sqlite, typeof _sqliteMix9>>>(toBe<5020>())
expectType<ErrorMessage<GetQueryError<typeof sqlite, typeof _sqliteMix9>>>(
	toBe<"Parentheses, function calls and CASE are nested more than 8 levels deep; simplify the expression or split the query">(),
)

// Check LIM-17 (sqlite): 20 sibling calls abs(a) + abs(b) + …
const _sqliteSiblings = await sqlite.query(
	`select abs(a) + abs(b) + abs(a) + abs(b) + abs(a) + abs(b) + abs(a) + abs(b) + abs(a) + abs(b) + abs(a) + abs(b) + abs(a) + abs(b) + abs(a) + abs(b) + abs(a) + abs(b) + abs(a) + abs(b) as x from t`,
)
expectType<typeof _sqliteSiblings>(toBe<{ x: number }[]>())
