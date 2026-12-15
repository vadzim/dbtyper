/**
 * Transactions of the SQLite drivers (RUN-34…RUN-36, RUN-40): dbtyper sends `BEGIN`, `COMMIT`, `ROLLBACK` and the
 * savepoint statements itself on the one connection, so `fn` may be async though both engines are synchronous
 * (better-sqlite3's own `db.transaction()` takes only synchronous functions). While a transaction is open, a call on
 * the database from outside it waits (RUN-36): the connection is never shared with someone else's transaction.
 */
import type { DriverTransactionOptions, SqlDriverParams } from "../core/sql-driver.ts"

/** RUN-34: the BEGIN statement of each mode; without one, `deferred` (SQLite's own default). */
const BEGIN_OF_MODE: Readonly<Record<string, string>> = {
	deferred: "BEGIN DEFERRED",
	immediate: "BEGIN IMMEDIATE",
	exclusive: "BEGIN EXCLUSIVE",
}

function beginStatement(options: DriverTransactionOptions): string {
	const mode = options?.["mode"] ?? "deferred"
	const begin = typeof mode === "string" ? BEGIN_OF_MODE[mode] : undefined
	if (begin === undefined) {
		throw new TypeError(`dbtyper: unknown SQLite transaction mode ${JSON.stringify(mode)}`)
	}
	return begin
}

/**
 * RUN-36: the turn of one connection. Transactions take it one after another; a call on the database waits only while
 * a transaction holds or awaits it, so outside transactions a call runs at once.
 */
class ConnectionTurn {
	#tail: Promise<void> = Promise.resolve()
	#count = 0

	/** A transaction holds the connection or waits for it. */
	get busy(): boolean {
		return this.#count > 0
	}

	async take<T>(op: () => T | Promise<T>): Promise<T> {
		this.#count++
		const before = this.#tail
		let done!: () => void
		this.#tail = new Promise(resolve => (done = resolve))
		try {
			await before
			return await op()
		} finally {
			this.#count--
			done()
		}
	}
}

/** One turn per connection (the engine's handle), shared by every driver made on it. */
const turns = new WeakMap<object, ConnectionTurn>()

/** The synchronous work of a SQLite driver on its connection (src/sqlite/sqlite-sql-driver.ts). */
export type SqliteWork = {
	querySync(sql: string, params?: SqlDriverParams): unknown[]
	streamSync(sql: string, params?: SqlDriverParams): Iterable<unknown>
	stream(sql: string, params?: SqlDriverParams): Promise<AsyncIterable<unknown>>
}

/** The methods of a driver on one connection: the database's (`txDriver` false) or a transaction's, at `depth`. */
export type SqliteMethods = {
	query(sql: string, params?: SqlDriverParams): Promise<unknown[]>
	stream(sql: string, params?: SqlDriverParams): Promise<AsyncIterable<unknown>>
	querySync(sql: string, params?: SqlDriverParams): unknown[]
	streamSync(sql: string, params?: SqlDriverParams): Iterable<unknown>
	transaction<R>(options: DriverTransactionOptions, fn: (txDriver: SqliteMethods) => Promise<R>): Promise<R>
}

/** SQLT-83, RUN-36: a sync call cannot wait for the transaction that holds the connection, and must not run inside it. */
function assertFree(connection: ConnectionTurn): void {
	if (connection.busy) {
		throw new Error(
			"dbtyper: querySync and streamSync cannot wait for the open transaction on this connection; use query or stream",
		)
	}
}

/** Runs `statement`, and if it fails runs nothing more: used where an error must not hide `fn`'s (RUN-30). */
function quietly(work: SqliteWork, statement: string): void {
	try {
		work.querySync(statement)
	} catch {
		// RUN-30: the caller rejects with the error that made it roll back (SQLite may have rolled back on its own)
	}
}

/**
 * RUN-35, RUN-36, RUN-40: the driver methods of the database on `handle`. Its `query` / `stream` wait while a
 * transaction holds the connection; `querySync` cannot wait and throws then. Its `transaction` runs `fn` on a driver
 * bound to the transaction, whose own `transaction` makes a savepoint.
 */
export function sqliteMethods(handle: object, work: SqliteWork): SqliteMethods {
	let turn = turns.get(handle)
	if (turn === undefined) {
		turn = new ConnectionTurn()
		turns.set(handle, turn)
	}
	const connection = turn
	const inTransaction = (depth: number): SqliteMethods => ({
		query: async (sql, params) => work.querySync(sql, params),
		stream: (sql, params) => work.stream(sql, params),
		querySync: (sql, params) => work.querySync(sql, params),
		streamSync: (sql, params) => work.streamSync(sql, params),
		transaction: (_options, fn) => savepoint(depth + 1, fn),
	})
	const savepoint = async <R>(depth: number, fn: (txDriver: SqliteMethods) => Promise<R>): Promise<R> => {
		const name = `dbtyper_savepoint_${depth}` // RUN-31: dbtyper's own names; one open savepoint per depth (RUN-32)
		work.querySync(`SAVEPOINT ${name}`)
		let result: R
		try {
			result = await fn(inTransaction(depth))
		} catch (error) {
			quietly(work, `ROLLBACK TO ${name}`)
			quietly(work, `RELEASE ${name}`)
			throw error
		}
		work.querySync(`RELEASE ${name}`)
		return result
	}
	return {
		query: async (sql, params) =>
			connection.busy ? connection.take(() => work.querySync(sql, params)) : work.querySync(sql, params),
		stream: (sql, params) =>
			connection.busy ? connection.take(() => work.stream(sql, params)) : work.stream(sql, params),
		querySync: (sql, params) => {
			assertFree(connection)
			return work.querySync(sql, params)
		},
		streamSync: (sql, params) => {
			assertFree(connection)
			return work.streamSync(sql, params)
		},
		transaction: (options, fn) =>
			connection.take(async () => {
				work.querySync(beginStatement(options)) // RUN-35: if BEGIN fails, `fn` is not called
				let result
				try {
					result = await fn(inTransaction(0))
				} catch (error) {
					quietly(work, "ROLLBACK")
					throw error
				}
				try {
					work.querySync("COMMIT")
				} catch (error) {
					quietly(work, "ROLLBACK") // RUN-29: nothing of the transaction is kept
					throw error
				}
				return result
			}),
	}
}
