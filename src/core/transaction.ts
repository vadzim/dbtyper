/**
 * Transactions at run time (RUN-26…RUN-41; DECISIONS #351). The driver begins, commits, rolls back and makes savepoints
 * (RUN-40); this module keeps what holds for every driver:
 * - RUN-30: `transaction` rejects with `fn`'s own error, whatever the rollback did;
 * - RUN-32: the calls of one `tx` run one after another in call order; a nested transaction holds that queue until it ends;
 * - RUN-37: a call on the database, or on an outer `tx`, from inside a transaction callback (its async context) rejects;
 * - RUN-38, RUN-39: once `fn` has settled, `tx`, its nested transactions and its streams reject, and nothing is sent.
 * Waiting for the one connection of SQLite (RUN-36) is the SQLite driver's (src/sqlite/sqlite-transaction.ts); the
 * RUN-37 rule is only here, keyed by the connection a driver names (`shareConnection`), so no driver repeats it (#356).
 */
import { AsyncLocalStorage } from "node:async_hooks"

import type { DriverConfig, DriverTransactionOptions, SqlDriver } from "./sql-driver.ts"
import { driverStream } from "./stream-requires-rows.ts"

const TX_ENDED_MESSAGE = "dbtyper: the transaction has already ended"
export const TX_INSIDE_MESSAGE =
	"dbtyper: the database was used inside its own transaction; use the transaction object instead"
const TX_UNSUPPORTED_MESSAGE = "dbtyper: this driver does not support transactions"

type Driver = SqlDriver<DriverConfig>
type Params = Record<string, unknown> | undefined

/**
 * RUN-37, RTC-7 (#356): the connection each driver runs on, when several drivers share one (two SQLite drivers made on
 * one handle are one session). A driver without an entry is its own connection.
 */
const connections = new WeakMap<object, object>()

/** Marks `driver` as running on `connection`: a call through it inside a transaction on that connection rejects (RUN-37). */
export function shareConnection(driver: Driver, connection: object): void {
	connections.set(driver, connection)
}

const connectionOf = (on: object): object => connections.get(on) ?? on

/** One open transaction or savepoint. Its owner is the outer scope, or for a top-level one the database's connection. */
class TxScope {
	constructor(driver: Driver, owner: TxScope | object) {
		this.driver = driver
		this.owner = owner
	}

	readonly driver: Driver
	readonly owner: TxScope | object

	/** `fn` has settled (RUN-38); the scope is ended when it or an outer scope has. */
	settled = false
	get ended(): boolean {
		return this.settled || (this.owner instanceof TxScope && this.owner.ended)
	}

	/** The last call in the queue (RUN-32); a call starts when the one before it has settled. */
	#tail: Promise<unknown> = Promise.resolve()
	#streams = new Set<AsyncIterator<unknown>>()

	/** RUN-32, RUN-37, RUN-38: `op` runs after the calls before it; an ended or misused scope rejects and sends nothing. */
	run<T>(op: () => Promise<T>): Promise<T> {
		if (this.ended) return Promise.reject(new Error(TX_ENDED_MESSAGE))
		if (isUsedInside(this)) return Promise.reject(new Error(TX_INSIDE_MESSAGE))
		const result = this.#tail.then(() => {
			if (this.ended) throw new Error(TX_ENDED_MESSAGE) // queued before `fn` settled, not started yet
			return op()
		})
		this.#tail = result.then(
			() => {},
			() => {},
		)
		return result
	}

	/** RUN-39: the stream reads only while the transaction is open; when `fn` settles, it is closed. */
	track<Row>(source: AsyncIterable<Row>): AsyncIterable<Row> {
		const ended = () => Promise.reject(new Error(TX_ENDED_MESSAGE))
		return {
			[Symbol.asyncIterator]: (): AsyncIterator<Row> => {
				if (this.ended) return { next: ended }
				const it = source[Symbol.asyncIterator]()
				this.#streams.add(it)
				return {
					next: () => (this.ended ? ended() : it.next()),
					return: async () => {
						this.#streams.delete(it)
						return (await it.return?.()) ?? { done: true, value: undefined }
					},
				}
			},
		}
	}

	/** RUN-38, RUN-39: `fn` has settled: no new call starts, open streams are closed, the running call ends. */
	async close(): Promise<void> {
		this.settled = true
		const streams = [...this.#streams]
		this.#streams.clear()
		await Promise.allSettled(streams.map(async it => it.return?.()))
		await this.#tail
	}
}

/** RUN-37: the scope whose callback the current async context runs in. */
const currentScope = new AsyncLocalStorage<TxScope>()

/**
 * RUN-37: true when the current async context is inside the callback of a transaction that `owner` (a database's
 * connection, or an outer scope) opened, and that callback or one nested in it (where the context is) has not settled.
 * A timer from a settled callback is outside; a nested callback still running after its outer one settled is inside.
 */
function isUsedInside(owner: TxScope | object): boolean {
	let live = false
	for (let scope = currentScope.getStore(); scope !== undefined;) {
		live ||= !scope.settled
		if (scope.owner === owner && live) return true
		scope = scope.owner instanceof TxScope ? scope.owner : undefined
	}
	return false
}

/**
 * RUN-37 for a call on a database (or a read of its stream): throws when it comes from inside a transaction on the same
 * connection; `on` is the database's driver or the connection named by `shareConnection`.
 */
export function assertNotInside(on: object): void {
	if (isUsedInside(connectionOf(on))) throw new Error(TX_INSIDE_MESSAGE)
}

/**
 * RUN-26, RUN-29, RUN-30, RUN-31, RUN-40: `fn(tx)` in a transaction of `driver` (`owner` a scope: a savepoint).
 * Resolves to what `fn` resolves to once the driver has committed; rejects with `fn`'s error when `fn` fails, with the
 * driver's when BEGIN or COMMIT fails.
 */
async function runTransaction<R>(
	driver: Driver,
	owner: TxScope | object,
	options: DriverTransactionOptions,
	fn: (tx: TransactionImpl) => R | PromiseLike<R>,
	sent: (statement: string) => string,
): Promise<R> {
	if (driver.transaction === undefined) throw new Error(TX_UNSUPPORTED_MESSAGE) // RUN-40, RUN-Q9
	let outcome: { ok: true; value: R } | { ok: false; error: unknown } | undefined
	try {
		await driver.transaction(options, async txDriver => {
			const scope = new TxScope(txDriver, owner)
			try {
				outcome = { ok: true, value: await currentScope.run(scope, () => fn(new TransactionImpl(scope, sent))) }
			} catch (error) {
				outcome = { ok: false, error }
			} finally {
				await scope.close()
			}
			if (!outcome.ok) throw outcome.error // the driver rolls back
		})
	} catch (driverError) {
		if (outcome?.ok === false) throw outcome.error // RUN-30: `fn`'s error, also when the rollback failed
		throw driverError // RUN-29, RUN-35: BEGIN or COMMIT failed
	}
	if (outcome === undefined)
		throw new Error("dbtyper: the driver's transaction resolved without calling its callback")
	if (!outcome.ok) throw outcome.error
	return outcome.value
}

/** RUN-26, RUN-33, RUN-34: `db.transaction(fn)` / `db.transaction(options, fn)` of a database on `driver`. */
export async function databaseTransaction(
	driver: Driver,
	sent: (statement: string) => string,
	optionsOrFn: unknown,
	maybeFn?: (tx: TransactionImpl) => unknown,
): Promise<unknown> {
	assertNotInside(driver) // RUN-37: including another db.transaction
	const [options, fn] =
		typeof optionsOrFn === "function"
			? [undefined, optionsOrFn as (tx: TransactionImpl) => unknown]
			: [optionsOrFn as DriverTransactionOptions, maybeFn]
	if (fn === undefined) throw new TypeError("dbtyper: transaction needs a callback")
	return runTransaction(driver, connectionOf(driver), options, fn, sent) // RUN-40: `options` exactly as given
}

/** The `tx` of a transaction (RUN-27): the query methods of a database, on the transaction's driver. */
export class TransactionImpl {
	constructor(scope: TxScope, sent: (statement: string) => string) {
		this.#scope = scope
		this.#sent = sent
	}

	#scope: TxScope
	/** RUN-27, RUN-54: the schema placeholder replaced as the database of the transaction does it. */
	#sent: (statement: string) => string

	query(statement: string, params?: Params): Promise<Array<unknown>> {
		return this.#scope.run(() => this.#scope.driver.query(this.#sent(statement), params))
	}

	async stream(statement: string, params?: Params): Promise<AsyncIterable<unknown>> {
		const source = await this.#scope.run(() => driverStream(this.#scope.driver, this.#sent(statement), params))
		return this.#scope.track(source)
	}

	queryUntyped(statement: string, params?: Params): Promise<Array<Record<string, unknown>>> {
		return this.query(statement, params) as Promise<Array<Record<string, unknown>>> // driver rows are row objects
	}

	streamUntyped(statement: string, params?: Params): Promise<AsyncIterable<Record<string, unknown>>> {
		return this.stream(statement, params) as Promise<AsyncIterable<Record<string, unknown>>>
	}

	/** RUN-31: a savepoint; it holds this transaction's queue until `fn` settles (RUN-32). */
	transaction<R>(fn: (tx: TransactionImpl) => R | PromiseLike<R>): Promise<R> {
		const scope = this.#scope
		return scope.run(() => runTransaction(scope.driver, scope, undefined, fn, this.#sent))
	}
}
