// #351: the type-level parts of the RUN-26…RUN-41 Checks (verification/runtime.md): the transaction callback, `tx` typed as `db`,
// Queryable / Transaction, nested transactions without options, and the options of each dialect.
import { createDriver, sqlMigrations, type Queryable, type SqlDriver, type Transaction } from "../../src/index.ts"
import { mockDriver, sqliteDriver, type MockDriverConfig } from "../test-utils/test-databases.ts"
import { expectType, toBe } from "../test-utils/type-test-utils.ts"

const sdb = sqlMigrations({ driver: sqliteDriver })
	.apply(`create table users (id integer primary key, name text not null);`)
	.database()
const pdb = sqlMigrations({ driver: mockDriver })
	.apply(
		`create schema if not exists "$schema"; create table "$schema".checkpoints (id integer not null, note text);`,
	)
	.database()
const users = sqlMigrations({ driver: mockDriver })
	.apply(`create table users (id integer primary key, name text not null);`)
	.database()

// Check RUN-26: the result is what fn returns or resolves to, typed
async function _run26() {
	const _n = await sdb.transaction(async tx => {
		await tx.query("insert into users (name) values ('a');")
		return 7
	})
	expectType<typeof _n>(toBe<number>())
	const _plain = await sdb.transaction(() => "x")
	expectType<typeof _plain>(toBe<string>())
	const _withOptions = await sdb.transaction({ mode: "immediate" }, async () => true)
	expectType<typeof _withOptions>(toBe<boolean>())
}

// Check RUN-27: tx is typed as db
async function _run27() {
	await sdb.transaction(async tx => {
		const _rows = await tx.query("select id, name from users;")
		expectType<typeof _rows>(toBe<Array<{ id: number; name: string }>>())
		const _viaDb = await sdb.query("select id, name from users;")
		expectType<typeof _rows>(toBe<typeof _viaDb>())
		// @ts-expect-error: dbtyper:2300 the same compile error as on db
		await tx.query("select nope from users;")
		// @ts-expect-error: dbtyper:2300 on db too
		await sdb.query("select nope from users;")
		// @ts-expect-error: a parameter of another type, as on db
		await tx.query("select id from users where id = :id;", { id: "x" })
		// @ts-expect-error: tx has no migrations
		void tx.migrations
		// @ts-expect-error: tx has no defaultSchema
		void tx.defaultSchema
		const _loose = await tx.queryUntyped("select 1 as x;")
		expectType<typeof _loose>(toBe<Array<Record<string, unknown>>>())
		const streamed = await tx.stream("select id from users;")
		for await (const _r of streamed) {
			expectType<typeof _r>(toBe<{ id: number }>())
		}
		for await (const _r of await tx.streamUntyped("select 1 as x;")) {
			expectType<typeof _r>(toBe<Record<string, unknown>>())
		}
	})
}

// Check RUN-27: the transaction of withSchema(name) types the placeholder as the database does, also nested
async function _run27WithSchema() {
	await pdb.withSchema("t").transaction(async tx => {
		const _rows = await tx.query(`select id from "$schema".checkpoints`)
		expectType<typeof _rows>(toBe<Array<{ id: number }>>())
		await tx.transaction(async t2 => {
			const _nested = await t2.query(`select id, note from "$schema".checkpoints`)
			expectType<typeof _nested>(toBe<Array<{ id: number; note: string | null }>>())
		})
	})
}

// Check RUN-28: Queryable<typeof db> is satisfied by db and by tx; Transaction<typeof db> is the type of tx
async function _run28() {
	async function add(q: Queryable<typeof sdb>) {
		return q.query("insert into users (name) values ('a') returning id;")
	}
	const _viaDb = await add(sdb)
	expectType<typeof _viaDb>(toBe<Array<{ id: number }>>())
	await sdb.transaction(tx => add(tx))
	let saved: Transaction<typeof sdb> | undefined
	await sdb.transaction(async tx => {
		saved = tx
	})
	void saved
	await sdb.transaction(async tx => {
		const t: Transaction<typeof sdb> = tx
		const q: Queryable<typeof sdb> = t
		void q
	})
	// a transaction of another database is not a Transaction<typeof sdb>
	await users.transaction(async tx => {
		// @ts-expect-error: the schema of another database
		const t: Transaction<typeof sdb> = tx
		void t
	})
}

// Check RUN-31: a nested transaction takes no options
async function _run31() {
	await sdb.transaction(async tx => {
		await tx.transaction(async t2 => {
			await t2.transaction(async () => {})
		})
		// @ts-expect-error: a nested transaction takes no options
		await tx.transaction({ mode: "immediate" }, async () => {})
	})
	await pdb.transaction(async tx => {
		// @ts-expect-error: a nested transaction takes no options
		await tx.transaction({ isolation: "serializable" }, async () => {})
	})
}

// Check RUN-33: PostgreSQL options
async function _run33() {
	await users.transaction({ isolation: "repeatable read", readOnly: true }, tx =>
		tx.queryUntyped("show transaction_isolation;"),
	)
	await users.transaction({ isolation: "read committed" }, async () => {})
	await users.transaction({ isolation: "serializable" }, async () => {})
	await users.transaction({ readOnly: false }, async () => {})
	await users.transaction({}, async () => {})
	// @ts-expect-error: read uncommitted is not offered
	await users.transaction({ isolation: "read uncommitted" }, async () => {})
}

// Check RUN-34: SQLite options, and an option of the other dialect on the options argument
async function _run34() {
	await sdb.transaction({ mode: "deferred" }, async () => {})
	await sdb.transaction({ mode: "immediate" }, async () => {})
	await sdb.transaction({ mode: "exclusive" }, async () => {})
	await sdb.transaction({}, async () => {})
	// @ts-expect-error: isolation is a PostgreSQL option
	await sdb.transaction({ isolation: "serializable" }, async () => {})
	// @ts-expect-error: readOnly is a PostgreSQL option
	await sdb.transaction({ readOnly: true }, async () => {})
	// @ts-expect-error: mode is a SQLite option
	await users.transaction({ mode: "deferred" }, async () => {})
	// @ts-expect-error: not a mode
	await sdb.transaction({ mode: "serializable" }, async () => {})
}

// Check RUN-40: createDriver accepts a transaction(options, fn) whose fn takes a driver bound to the transaction
const _driverWithTransaction: SqlDriver<MockDriverConfig> = createDriver<MockDriverConfig>({
	query: async () => [],
	transaction: async (_options, fn) => fn(_driverWithTransaction),
})
