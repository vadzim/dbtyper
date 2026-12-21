/**
 * Transactions of the SQLite drivers (RUN-34…RUN-36, RUN-40): dbtyper sends `BEGIN`, `COMMIT`, `ROLLBACK` and the
 * savepoint statements itself on the one connection, so `fn` may be async though both engines are synchronous
 * (better-sqlite3's own `db.transaction()` takes only synchronous functions). While a transaction is open, a call on
 * the database from outside it waits (RUN-36): the connection is never shared with someone else's transaction.
 */
import { AsyncLocalStorage } from "node:async_hooks"

import type { DriverTransactionOptions, SqlDriverParams } from "../core/sql-driver.ts"
import { TX_INSIDE_MESSAGE } from "../core/transaction.ts"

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
type SqliteWork = {
	querySync(sql: string, params?: SqlDriverParams): unknown[]
	streamSync(sql: string, params?: SqlDriverParams): Iterable<unknown>
	stream(sql: string, params?: SqlDriverParams): Promise<AsyncIterable<unknown>>
}

/** The methods of a driver on one connection: the database's, or those bound to its open transaction. */
export type SqliteMethods = {
	query(sql: string, params?: SqlDriverParams): Promise<unknown[]>
	stream(sql: string, params?: SqlDriverParams): Promise<AsyncIterable<unknown>>
	querySync(sql: string, params?: SqlDriverParams): unknown[]
	streamSync(sql: string, params?: SqlDriverParams): Iterable<unknown>
	transaction<R>(options: DriverTransactionOptions, fn: (txDriver: SqliteMethods) => Promise<R>): Promise<R>
}

/** RUN-37 on the connection: the transaction whose callback the current async context runs in (`open` until it settles). */
const holder = new AsyncLocalStorage<{ connection: ConnectionTurn; open: boolean }>()

/**
 * SQLT-83, RUN-36, RUN-37: a call on the database from inside a transaction callback on this connection (also through
 * another driver made on the same handle) rejects; a sync call cannot wait for a transaction held elsewhere.
 */
function assertNotHeldHere(connection: ConnectionTurn): void {
	const held = holder.getStore()
	if (held !== undefined && held.connection === connection && held.open) throw new Error(TX_INSIDE_MESSAGE)
}

function assertFree(connection: ConnectionTurn): void {
	assertNotHeldHere(connection)
	if (connection.busy) {
		throw new Error(
			"dbtyper: querySync and streamSync cannot wait for the open transaction on this connection; use query or stream",
		)
	}
}

/** Runs `statement` and returns its error instead of throwing it: where an error must not hide `fn`'s (RUN-30). */
function quietly(work: SqliteWork, statement: string): unknown {
	try {
		work.querySync(statement)
		return undefined
	} catch (error) {
		return error ?? new Error(`dbtyper: ${statement} failed`)
	}
}

/**
 * RUN-36: a stream of the database is read row by row later; each step waits for its turn while a transaction holds the
 * connection, so it never reads inside someone else's transaction.
 */
function inTurn(connection: ConnectionTurn, source: AsyncIterable<unknown>): AsyncIterable<unknown> {
	return {
		[Symbol.asyncIterator]: () => {
			const it = source[Symbol.asyncIterator]()
			const step = <T>(op: () => Promise<T>) => {
				assertNotHeldHere(connection) // RUN-37: it would wait for the transaction around it
				return connection.busy ? connection.take(op) : op()
			}
			return {
				next: async () => step(() => it.next()),
				// closing only resets the statement: it never waits (a close from inside a callback would wait for ever)
				return: async () => (await it.return?.()) ?? { done: true, value: undefined },
			}
		},
	}
}

/** The state of one top-level transaction: a savepoint that could not be rolled back spoils it (RUN-29, RUN-31). */
type TransactionState = { spoiled: unknown }

let savepoints = 0

/**
 * RUN-35, RUN-36, RUN-40: the driver methods of the database on `handle`. Its `query` / `stream` wait while a
 * transaction holds the connection; `querySync` cannot wait and throws then. Its `transaction` runs `fn` on a driver
 * bound to the transaction, whose own `transaction` makes a savepoint. `inTransaction` reads the engine's own flag
 * (better-sqlite3 `inTransaction`, node:sqlite `isTransaction`): SQLite may end a transaction by itself
 * (`INSERT OR ROLLBACK`, `RAISE(ROLLBACK)`, a full disk), and then no statement of `fn` may run outside it.
 */
export function sqliteMethods(
	handle: object,
	inTransaction: () => boolean | undefined,
	work: SqliteWork,
): SqliteMethods {
	let turn = turns.get(handle)
	if (turn === undefined) {
		turn = new ConnectionTurn()
		turns.set(handle, turn)
	}
	const connection = turn
	const assertStillOpen = (state: TransactionState) => {
		if (state.spoiled !== undefined) throw state.spoiled
		if (inTransaction() === false) {
			throw new Error(
				"dbtyper: SQLite rolled the transaction back by itself (e.g. INSERT OR ROLLBACK, RAISE(ROLLBACK))",
			)
		}
	}
	const bound = (state: TransactionState): SqliteMethods => ({
		query: async (sql, params) => {
			assertStillOpen(state)
			return work.querySync(sql, params)
		},
		stream: async (sql, params) => {
			assertStillOpen(state)
			return work.stream(sql, params)
		},
		querySync: (sql, params) => {
			assertStillOpen(state)
			return work.querySync(sql, params)
		},
		streamSync: (sql, params) => {
			assertStillOpen(state)
			return work.streamSync(sql, params)
		},
		transaction: (_options, fn) => savepoint(state, fn),
	})
	const savepoint = async <R>(state: TransactionState, fn: (txDriver: SqliteMethods) => Promise<R>): Promise<R> => {
		assertStillOpen(state)
		const name = `dbtyper_savepoint_${++savepoints}` // RUN-31: dbtyper's own names, never reused
		work.querySync(`SAVEPOINT ${name}`)
		let result: R
		try {
			result = await fn(bound(state))
		} catch (error) {
			// RUN-31: a savepoint that cannot be rolled back would keep its work: the whole transaction is spoiled
			const failed = quietly(work, `ROLLBACK TO ${name}`) ?? quietly(work, `RELEASE ${name}`)
			if (failed !== undefined && state.spoiled === undefined) state.spoiled = failed
			throw error
		}
		work.querySync(`RELEASE ${name}`)
		return result
	}
	return {
		query: async (sql, params) => {
			assertNotHeldHere(connection)
			return connection.busy ? connection.take(() => work.querySync(sql, params)) : work.querySync(sql, params)
		},
		stream: async (sql, params) => {
			assertNotHeldHere(connection)
			const source = await (connection.busy
				? connection.take(() => work.stream(sql, params))
				: work.stream(sql, params))
			return inTurn(connection, source)
		},
		querySync: (sql, params) => {
			assertFree(connection)
			return work.querySync(sql, params)
		},
		streamSync: (sql, params) => {
			assertFree(connection)
			return work.streamSync(sql, params)
		},
		transaction: (options, fn) => {
			assertNotHeldHere(connection)
			return connection.take(async () => {
				work.querySync(beginStatement(options)) // RUN-35: if BEGIN fails, `fn` is not called
				const state: TransactionState = { spoiled: undefined }
				const held = { connection, open: true }
				let result
				try {
					result = await holder.run(held, () => fn(bound(state)))
				} catch (error) {
					quietly(work, "ROLLBACK")
					throw error
				} finally {
					held.open = false
				}
				try {
					assertStillOpen(state)
					work.querySync("COMMIT")
				} catch (error) {
					quietly(work, "ROLLBACK") // RUN-29: nothing of the transaction is kept
					throw error
				}
				return result
			})
		},
	}
}
