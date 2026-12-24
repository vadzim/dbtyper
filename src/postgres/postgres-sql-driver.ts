import type postgres from "postgres"

import {
	createDriver,
	type DriverTransactionOptions,
	type SqlDriver,
	type SqlDriverParams,
} from "../core/sql-database.ts"
import { STREAM_REQUIRES_ROWS_MESSAGE } from "../core/stream-requires-rows.ts"
import { POSTGRES_SCAN_RULES, skipNonCode } from "../core/sql-text-scanner.ts"
import { bindColonNamedParamsForPg } from "./bind-colon-named-params-for-pg.ts"
import { hasSeveralStatements } from "./has-several-statements.ts"
import { transactionStream } from "./transaction-cursor.ts"
import { untypedArrayParams } from "./untyped-array-params.ts"
import type { PostgresParamTypeMap, PostgresTypeMap } from "./postgres-type-map.ts"

export type PostgresDriverConfig<Bigint extends boolean = false> = {
	dialect: "postgres"
	scalarTypes: PostgresTypeMap<Bigint>
	paramTypes: PostgresParamTypeMap<Bigint>
	syntax: "named-params" | "indexed-params"
	typeMapName: `postgres ${Bigint}` // the schema cache key (DriverConfig)
}

export type PostgresSqlDriverConfig = {
	/** Connected **`postgres()`** client from the **`postgres`** package. */
	sql: ReturnType<typeof postgres>
	/**
	 * Server-side cursor batch size for **`stream`** (`postgres` **`cursor`**).
	 * @default 50
	 */
	pageSize?: number
	/**
	 * PGT-4: type-level switch for `int8` → `bigint`. Set it only when your `postgres` client parses int8 to BigInt
	 * (dbtyper never changes the client's parsers, PGT-3).
	 * @default false
	 */
	bigint?: boolean
}

/** The highest `$n` the text reads outside strings, quoted names, comments and dollar bodies (0: none). */
function highestDollarParam(sql: string): number {
	let max = 0
	let i = 0
	while (i < sql.length) {
		const skipTo = skipNonCode(sql, i, POSTGRES_SCAN_RULES)
		if (skipTo > i) {
			i = skipTo
		} else if (sql[i] === "$" && /[0-9]/.test(sql[i + 1] ?? "")) {
			let j = i + 1
			while (/[0-9]/.test(sql[j] ?? "")) j++
			max = Math.max(max, Number(sql.slice(i + 1, j)))
			i = j
		} else {
			i++
		}
	}
	return max
}

/** PARAM-14 (#170): PostgreSQL rejects a Bind with more values than the text reads, so a surplus value is left out. */
function pgQueryArgs(text: string, params?: SqlDriverParams): { text: string; values: readonly unknown[] } {
	if (params === undefined) {
		return { text, values: [] }
	}
	if (Array.isArray(params)) {
		// PARAM-15: parameters are `$n` only; `?`, `?|`, `?&` are jsonb operators and are sent unchanged.
		return { text, values: params.slice(0, highestDollarParam(text)) }
	}
	return bindColonNamedParamsForPg(text, params as Record<string, unknown>)
}

/** STMT-Q5 (#323): PostgreSQL refuses several statements in one prepared (parameterized) statement; say so before sending. */
const SEVERAL_STATEMENTS_WITH_PARAMS_MESSAGE =
	"PostgreSQL cannot run several statements with parameters in one call; send one statement per query call"

const STREAM_SEVERAL_STATEMENTS_MESSAGE =
	"PostgreSQL cannot stream several statements; send one statement per stream call"

/** STMT-Q5 (#323): `unsafe` without parameters resolves an array of result sets for several statements; the rows of the last one are the result. */
function lastResultRows(rows: readonly unknown[]): readonly unknown[] {
	const last = rows[rows.length - 1]
	return rows.length > 0 && Array.isArray(last) ? last : rows
}

/** RUN-33: the words each option adds to `BEGIN` (an omitted field keeps the server's default). */
const ISOLATION_WORDS: Readonly<Record<string, string>> = {
	"read committed": "isolation level read committed",
	"repeatable read": "isolation level repeatable read",
	serializable: "isolation level serializable",
}

/** RUN-33: `options` of `db.transaction` as the text postgres.js puts after `begin`. */
function beginOptions(options: DriverTransactionOptions): string {
	const isolation = options?.["isolation"]
	const readOnly = options?.["readOnly"]
	const words = isolation === undefined ? "" : typeof isolation === "string" ? ISOLATION_WORDS[isolation] : undefined
	if (words === undefined) throw new TypeError(`dbtyper: unknown isolation level ${JSON.stringify(isolation)}`)
	if (readOnly !== undefined && typeof readOnly !== "boolean")
		throw new TypeError("dbtyper: readOnly must be a boolean")
	return `${words}${readOnly === undefined ? "" : readOnly ? " read only" : " read write"}`.trim()
}

/**
 * PGT-36 (#141, PGT-Q4 A): `postgres` 4 defaults to `infer: false`, so it types no parameter itself (the server
 * decides): `Date`/boolean/array parameters then fail where PostgreSQL cannot type the position, and `timestamp`
 * values are read as UTC, which breaks the types of PGT-7. `postgres` 3 has no `infer` option (`undefined`), so only
 * an explicit `false` is rejected. The client's options are read once, here, at driver creation.
 */
function rejectPostgres4WithoutInfer(sql: ReturnType<typeof postgres>): void {
	const infer: unknown = (sql.options as { infer?: unknown } | undefined)?.infer
	if (infer === false) {
		throw new TypeError(
			"dbtyper: the `postgres` 4 client must be created with `infer: true`: postgres(url, { infer: true }) (PGT-36)",
		)
	}
}

/** The client, a transaction of it (`sql.begin`) or a savepoint (`savepoint`): the queries go the same way (RUN-40). */
type PostgresClient = Pick<ReturnType<typeof postgres>, "unsafe" | "typed">

function createConnectedPostgresDriver(
	sql: PostgresClient,
	pageSize: number,
	/** True for a transaction or savepoint: its stream is an SQL cursor (transaction-cursor.ts, #356). */
	inOpenTransaction: boolean,
	/** RUN-40: `sql.begin` on the client; `savepoint` in a transaction. */
	transaction: (
		options: DriverTransactionOptions,
		fn: (tx: postgres.TransactionSql) => Promise<unknown>,
	) => Promise<unknown>,
): SqlDriver<PostgresDriverConfig> {
	/** #404: array parameters go out untyped, for the server to type (untyped-array-params.ts). */
	const queryArgs = (text: string, params?: SqlDriverParams) => {
		const args = pgQueryArgs(text, params)
		return { text: args.text, values: untypedArrayParams(sql, args.values) }
	}
	const inTransaction = (tx: postgres.TransactionSql) =>
		createConnectedPostgresDriver(tx, pageSize, true, (_options, fn) => tx.savepoint(fn))
	return createDriver<PostgresDriverConfig>({
		// RUN-40: postgres.js reserves one connection for the transaction (RUN-36) and settles as `fn` does; the
		// result goes back through dbtyper (src/core/transaction.ts), so postgres.js never unwraps an array of it.
		async transaction<R>(
			options: DriverTransactionOptions,
			fn: (txDriver: SqlDriver<PostgresDriverConfig>) => Promise<R>,
		) {
			let result: { value: R } | undefined
			await transaction(options, async tx => {
				result = { value: await fn(inTransaction(tx)) }
			})
			if (result === undefined) throw new Error("dbtyper: postgres.js ended the transaction without its callback")
			return result.value
		},
		defaultSchema: "public",
		scanRules: POSTGRES_SCAN_RULES,
		async query(text: string, params?: SqlDriverParams) {
			const { text: sqlText, values } = queryArgs(text, params)
			if (values.length > 0) {
				if (hasSeveralStatements(sqlText)) throw new Error(SEVERAL_STATEMENTS_WITH_PARAMS_MESSAGE)
				return [...(await sql.unsafe(sqlText, [...values] as never))] as unknown[]
			}
			return [...lastResultRows(await sql.unsafe(sqlText))] as unknown[]
		},

		async stream(text: string, params?: SqlDriverParams): Promise<AsyncIterable<unknown>> {
			const { text: sqlText, values } = queryArgs(text, params)
			if (hasSeveralStatements(sqlText)) throw new Error(STREAM_SEVERAL_STATEMENTS_MESSAGE)
			const pending = () => (values.length > 0 ? sql.unsafe(sqlText, [...values] as never) : sql.unsafe(sqlText))
			// RUN-12: a statement without result columns cannot be streamed (the cursor would just end without rows).
			if ((await pending().describe()).columns.length === 0) {
				throw new Error(STREAM_REQUIRES_ROWS_MESSAGE)
			}
			if (inOpenTransaction) return transactionStream(sql, sqlText, values, pageSize)

			// outside a transaction the cursor holds one connection of the pool; other calls take other connections (RUN-36)
			return (async function* () {
				// Use postgres.js cursor for true streaming with server-side cursor
				const cursor = pending().cursor(pageSize)

				for await (const rows of cursor) {
					for (const row of rows) {
						yield row
					}
				}
			})()
		},
	})
}

/**
 * Adapts [postgres](https://github.com/porsager/postgres) to dbtyper’s {@link SqlDriver}.
 * Uses `unsafe` for dynamic SQL strings; only pass strings you already validated at compile time
 * via dbtyper (or trusted literals).
 *
 * Accepts positional parameter arrays or `:name` maps; `:name` tokens are rewritten to `$1`, `$2`, … (skipping
 * PostgreSQL `::` casts and `:name` inside single-quoted literals).
 */
export function postgresSqlDriver(
	config: PostgresSqlDriverConfig & { bigint: true },
): SqlDriver<PostgresDriverConfig<true>>
export function postgresSqlDriver(config: PostgresSqlDriverConfig): SqlDriver<PostgresDriverConfig>
export function postgresSqlDriver(
	config: PostgresSqlDriverConfig,
): SqlDriver<PostgresDriverConfig> | SqlDriver<PostgresDriverConfig<true>> {
	rejectPostgres4WithoutInfer(config.sql)
	const pageSize = config.pageSize ?? 50
	const sql = config.sql
	return createConnectedPostgresDriver(sql, pageSize, false, (options, fn) => sql.begin(beginOptions(options), fn))
}
