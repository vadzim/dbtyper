import type { Errors } from "../dbtyper-error.ts"
import type { DriverConfig, SqlDriver } from "./sql-driver.ts"

/**
 * The 3501 message as a run-time string (drivers and migrations throw it). `satisfies` ties it to the registry text,
 * so the copies cannot drift from src/dbtyper-error.ts.
 */
export const STREAM_REQUIRES_ROWS_MESSAGE =
	"stream() requires a row-returning statement (SELECT or RETURNING clause)" satisfies Errors["STREAM_REQUIRES_A_ROW_RETURNING_STATEMENT"]["msg"][0]

const NO_ROWS_FIRST_WORD =
	/^(?:insert|update|delete|merge|create|drop|alter|truncate|grant|revoke|begin|commit|rollback|savepoint|release|set|vacuum|analyze|attach|detach|reindex|comment|replace)\b/i

/**
 * RUN-12 for a driver without its own `stream` (`createDriver`): its `query` returns `[]` for a statement without rows
 * as it does for a SELECT that found none, so the text decides: a data or schema change without RETURNING cannot be
 * streamed. Only checked when no rows came back, so a statement that did return rows is never rejected.
 */
export function isStatementWithoutRows(statement: string): boolean {
	const text = statement.replace(/^(?:\s+|--[^\n]*(?:\n|$)|\/\*[\s\S]*?\*\/)+/, "")
	return NO_ROWS_FIRST_WORD.test(text) && !/\breturning\b/i.test(text)
}

/**
 * `stream` of a database or a transaction on `driver` (RUN-11, RUN-39): the driver's own `stream`, or the rows of its
 * `query`, with the RUN-12 check above.
 */
export async function driverStream(
	driver: SqlDriver<DriverConfig>,
	statement: string,
	params: Record<string, unknown> | undefined,
): Promise<AsyncIterable<unknown>> {
	if (driver.stream !== undefined) {
		return await driver.stream(statement, params)
	}
	const rows = await driver.query(statement, params)
	if (!Array.isArray(rows) || (rows.length === 0 && isStatementWithoutRows(statement))) {
		throw new Error(STREAM_REQUIRES_ROWS_MESSAGE)
	}
	return (async function* () {
		yield* rows
	})()
}
