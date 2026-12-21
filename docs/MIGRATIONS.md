# Migrations

dbtyper reads your schema from the migrations your application runs. It never runs a migration itself and never connects to a database to type a query: the migration chain only builds the **type** of the schema. Running the same SQL against the database is the job of your migration runner, and this page shows how to give both the same files.

## Migration modules and the chain

Use **`migration(sql)`** for SQL that is a **real migration**: versioned DDL and data changes you expect every environment to run, in order, production included. `migration(sql)` returns its SQL unchanged and keeps its literal type, so the SQL is still type-checked when it goes through `apply`. A module exports a `generateSql()` function that returns that SQL; the runner picks up the modules in order. Migration modules may be JavaScript files: `migration()` is the identity at run time, and a plain `.js` module is what most runners load.

```js
// migrations/001.do.users.js
import { migration } from "dbtyper"

export const generateSql = () =>
	migration(`
		create table users (
			id serial primary key,
			email text not null
		);
	`)
```

A migration that dbtyper cannot read (see below) exports its schema effect next to its SQL:

```js
// migrations/002.do.events.js
import { migration } from "dbtyper"

export const generateSql = () =>
	migration(`
		create table events (id integer not null, at timestamptz not null) partition by range (at);
		create table events_2026 partition of events for values from ('2026-01-01') to ('2027-01-01');
	`)

export const effect = () => migration(`create table events (id integer not null, at timestamptz not null);`)
```

The chain is `sqlMigrations({ driver }).apply(sql)…database()`. Each `apply` adds one migration to the type, so by the end the library knows every table. `database.migrations` lists the SQL of every step in chain order as `{ source, path }`: `source` is the SQL exactly as given and `path` is the name you passed as the second argument of `apply` (an empty string without one). Your runner reads that list, or the same modules.

```ts
// src/db.ts
import postgres from "postgres"
import { sqlMigrations } from "dbtyper"
import { postgresSqlDriver } from "dbtyper/postgres"

const sql = postgres("postgres://user:password@localhost:5432/app")

const users = await import("../migrations/001.do.users.js")
const events = await import("../migrations/002.do.events.js")

export const db = sqlMigrations({ driver: postgresSqlDriver({ sql }) })
	.apply(users.generateSql(), "001")
	.applyUntyped(events.generateSql(), { effect: events.effect(), name: "002" })
	.database()

for (const migration of db.migrations) console.log(migration.path, migration.source.length)

const rows = await db.query("select id, email from users")
// rows: { id: number; email: string }[]

const partitioned = await db.query("select id, at from events")
// partitioned: { id: number; at: Date }[]
```

The default schema of a PostgreSQL chain is `public`, which exists from the start, and of a SQLite chain `main`; `database.defaultSchema` says which.

## Untyped migration steps

A migration dbtyper cannot parse yet (a partitioned table, an R-Tree virtual table, a PL/pgSQL `DO` block, a trigger) does not block the chain. Put it in an untyped step and state its schema effect as DDL that dbtyper does parse:

- **`applyUntyped(sql, { effect?, name? })`**: `sql` (any `string`, also one read from a `.sql` file) is never parsed. It is listed in `database.migrations` as `{ source: sql, path: name }` (`name` defaults to `""`), unchanged, so your runner runs it as written. The schema after the step is the schema before it changed by `effect`; without `effect` it is unchanged (a trigger, a function, a data fix).
- **`effect`**: DDL in the chain's dialect (`create table`, `alter table`, `create type`, …), checked with the same rules and errors as the same text in `apply`, and never sent to the database. It must be a string literal or `migration(...)` (error 6001); it may not hold `SELECT`, `WITH`, `INSERT`, `UPDATE` or `DELETE` (6000) and must hold at least one statement (6002). An error is reported on the `effect` property.
- **`declare(effect)`**: a types-only step: the effect changes the schema, nothing is recorded or run. Use it to adopt dbtyper in a project with a long history: `sqlMigrations({ driver }).declare(currentSchemaDdl).apply(m301)…`, where `currentSchemaDdl` is the live schema as DDL (a trimmed `pg_dump --schema-only` or SQLite `.schema`). If fresh databases must still be created from the dump, use `.applyUntyped(dumpSql, { effect: currentSchemaDdl })` instead. `declare` may stand anywhere, for example for tables an extension creates.
- **dbtyper trusts the effect.** It never compares it with `sql` or with the database: an effect that misstates the SQL gives types that do not match the database. Keep the effect next to its SQL, as `002.do.events.js` above does.

More in [Untyped SQL](./UNTYPED.md). Complete examples: [`examples/typed-sqlite-node/migrations/003.do.spots.js`](../examples/typed-sqlite-node/migrations/003.do.spots.js) (an R-Tree table) and [`examples/typed-postgres/migrations/005.do.events.js`](../examples/typed-postgres/migrations/005.do.events.js) (a partitioned table).

## Recipe: PostgreSQL with postgrator

[postgrator](https://github.com/rickbergfalk/postgrator) runs the `*.do.*.js` modules of a folder in order and records what it has run in a table of the database. Point its `migrationPattern` at the same modules the chain imports, and give it your `postgres` client to run the queries:

```js
// migrations/001.do.users.js
import { migration } from "dbtyper"

export const generateSql = () =>
	migration(`
		create table users (
			id serial primary key,
			email text not null
		);
	`)
```

```ts
// src/db.ts
import { sqlMigrations } from "dbtyper"
import { postgresSqlDriver } from "dbtyper/postgres"
import type { Sql } from "postgres"

// The chain: the same modules that postgrator runs.
export async function createDb(sql: Sql) {
	return sqlMigrations({ driver: postgresSqlDriver({ sql }) })
		.apply((await import("../migrations/001.do.users.js")).generateSql())
		.database()
}
```

```ts
// scripts/migrate.ts
import { join } from "node:path"

import Postgrator from "postgrator"
import postgres from "postgres"

const databaseUrl = process.env["DATABASE_URL"] ?? ""
const sql = postgres(databaseUrl, { max: 1 })
try {
	const postgrator = new Postgrator({
		migrationPattern: join(import.meta.dirname, "../migrations/*.do.*.js"),
		driver: "pg",
		database: new URL(databaseUrl).pathname.replace(/^\//, ""),
		execQuery: async query => ({ rows: [...(await sql.unsafe(query))] as unknown[] }),
	})
	await postgrator.migrate()
} finally {
	await sql.end()
}
```

Run it with `node scripts/migrate.ts`, then start the application. Add a module (`002.do.…js`) and an `apply` line for it, and both the database and the types move together. A runnable setup is `examples/typed-postgres`.

## Recipe: SQLite with `PRAGMA user_version`

SQLite keeps a free integer in the database file, `PRAGMA user_version`, which is enough for a runner: it holds the number of migrations applied. A list of the modules feeds both the chain and the runner, so they cannot drift apart:

```js
// migrations/001.do.users.js
import { migration } from "dbtyper"

export const generateSql = () =>
	migration(`
		create table users (
			id integer primary key,
			email text not null
		);
	`)
```

```ts
// src/db.ts
import { sqlMigrations } from "dbtyper"
import type { SqliteSqlDriver } from "dbtyper/sqlite"

/** The migration modules, in order. The same modules feed the chain below and the runner. */
export const migrationModules = [() => import("../migrations/001.do.users.js")] as const

export async function createDb(driver: SqliteSqlDriver) {
	return sqlMigrations({ driver })
		.apply((await import("../migrations/001.do.users.js")).generateSql())
		.database()
}
```

```ts
// src/migrate.ts
import type { Database } from "better-sqlite3"

import { migrationModules } from "./db.ts"

/** Runs the migrations not run yet; `PRAGMA user_version` is the number run so far. */
export async function migrate(sqlite: Database) {
	const row = sqlite.prepare("pragma user_version").get() as { user_version: number }
	for (const [index, load] of migrationModules.entries()) {
		if (index < row.user_version) continue
		const { generateSql } = await load()
		sqlite.exec("begin")
		try {
			sqlite.exec(generateSql())
			sqlite.exec(`pragma user_version = ${index + 1}`)
			sqlite.exec("commit")
		} catch (error) {
			sqlite.exec("rollback")
			throw error
		}
	}
}
```

Call `await migrate(sqlite)` before the first query. A runnable setup is `examples/typed-sqlite-better` (with `node:sqlite`, `examples/typed-sqlite-node`).
