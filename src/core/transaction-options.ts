import type { Dialects } from "./dialect.ts"
import type { DriverConfig } from "./sql-driver.ts"

/**
 * RUN-33: the options of a PostgreSQL `db.transaction`; they become `BEGIN ISOLATION LEVEL … READ ONLY|READ WRITE`, and
 * an omitted field keeps the server's default. `read uncommitted` is not offered: PostgreSQL runs it as `read committed`.
 */
export type PostgresTransactionOptions = {
	isolation?: "read committed" | "repeatable read" | "serializable"
	readOnly?: boolean
}

/** RUN-34: the options of a SQLite `db.transaction`; `mode` becomes `BEGIN DEFERRED|IMMEDIATE|EXCLUSIVE` (default deferred). */
export type SqliteTransactionOptions = {
	mode?: "deferred" | "immediate" | "exclusive"
}

/** The `options` of `db.transaction` for the chain's dialect (the `transactionOptions` row of {@link Dialects}). */
export type TransactionOptionsOf<Config extends DriverConfig> = Dialects[Config["dialect"]]["transactionOptions"]
