# Quick start

One quick start per setup: each goes from an empty folder to a typed row. Pick the one that matches your driver.

|                                   | Driver                               | Engine     | Runnable example                                                 |
| --------------------------------- | ------------------------------------ | ---------- | ---------------------------------------------------------------- |
| [postgres.js](#postgresjs)        | `postgresSqlDriver`                  | PostgreSQL | [typed-postgres](../examples/typed-postgres/README.md)           |
| [better-sqlite3](#better-sqlite3) | `betterSqlite3Driver`                | SQLite     | [typed-sqlite-better](../examples/typed-sqlite-better/README.md) |
| [node:sqlite](#nodesqlite)        | `nodeSqliteDriver`                   | SQLite     | [typed-sqlite-node](../examples/typed-sqlite-node/README.md)     |
| [NestJS](#nestjs)                 | `dbtyper-nest` + `postgresSqlDriver` | PostgreSQL | [nest-postgres](../examples/nest-postgres/README.md)             |

The steps are the same everywhere:

1. Install `dbtyper` and the driver, and set the `tsconfig.json` options below.
2. Write the SQL of your schema in a **migration module**: a file that exports its SQL through `migration(...)`.
3. Build the **chain**: `sqlMigrations({ driver }).apply(sql)…database()`. It reads the migrations at the type level and gives you `db`.
4. Run the same SQL against the database. dbtyper never connects to a database to type a query and never runs a migration itself; `db.migrations` lists the SQL to run, in order. A real project uses a migration runner for this ([Migrations](./MIGRATIONS.md)); the quick starts run every migration once on an empty database, which is enough for a first run.
5. Call `db.query(sql, params)` and `db.stream(sql, params)` with plain SQL. Hover `rows` in your editor to see its type; `tsc --noEmit` checks every query.

Requirements: Node.js 22.13 or newer (the quick starts run TypeScript files with `node file.ts`, which needs 22.18 or newer, or any TypeScript runner), TypeScript 7.0 or newer, and `"strict": true` and `"module": "nodenext"` in `tsconfig.json`. dbtyper is ESM-only, so [`package.json`](../package.json) has `"type": "module"`.

Every block on this page is checked: the files of a section are type-checked together, and a CI job installs the packed packages into an empty folder, follows each section and compares the printed output with the output shown.

## postgres.js

An empty PostgreSQL database and its URL in `DATABASE_URL` are all it needs.

```sh
mkdir quick-start && cd quick-start
npm init -y
npm pkg set type=module
npm i dbtyper postgres@3
npm i -D typescript @types/node
```

`tsconfig.json`; the `allowImportingTsExtensions` option lets the files import each other with the `.ts` extension that `node` needs:

```json
// tsconfig.json
{
	"compilerOptions": {
		"strict": true,
		"module": "nodenext",
		"noEmit": true,
		"allowImportingTsExtensions": true,
		"skipLibCheck": true,
		"types": ["node"]
	}
}
```

The migration. A PostgreSQL chain starts with the schema `public`, so the first migration creates its tables directly:

```ts
// migrations/001.do.users.ts
import { migration } from "dbtyper"

export const generateSql = () =>
	migration(`
		create table users (
			id serial primary key,
			email text not null,
			name text
		);
	`)
```

The chain. `postgresSqlDriver` takes the `postgres` client. These quick starts use `postgres` 3; a `postgres` 4 client is created with `postgres(url, { infer: true })` ([Install](../README.md#install)):

```ts
// src/db.ts
import { sqlMigrations } from "dbtyper"
import { postgresSqlDriver } from "dbtyper/postgres"
import type { Sql } from "postgres"

export async function createDb(sql: Sql) {
	return sqlMigrations({ driver: postgresSqlDriver({ sql }) })
		.apply((await import("../migrations/001.do.users.ts")).generateSql())
		.database()
}
```

Query it:

```ts
// src/main.ts
import postgres from "postgres"

import { createDb } from "./db.ts"

const sql = postgres(process.env["DATABASE_URL"] ?? "")
const db = await createDb(sql)

// Run the same SQL the types came from.
for (const migration of db.migrations) await sql.unsafe(migration.source)

await db.query("insert into users (email, name) values (:email, :name)", { email: "ann@example.com", name: "Ann" })
await db.query("insert into users (email, name) values (:email, :name)", { email: "bob@example.com", name: null })

const rows = await db.query("select id, email, name from users where email = :email", { email: "ann@example.com" })
// rows: { id: number; email: string; name: string | null }[]
for (const row of rows) console.log(row.id, row.email, row.name)

for await (const row of await db.stream("select email from users order by id")) console.log(row.email)

await sql.end()
```

Run the type check and the program:

```sh
npx tsc --noEmit
DATABASE_URL=postgres://user:password@localhost:5432/dbname node src/main.ts
```

```output
1 ann@example.com Ann
ann@example.com
bob@example.com
```

`name` is `string | null` because the column is declared without `NOT NULL`; `id` and `email` are plain `number` and `string`. Misspell a column in either query and `tsc` reports the error on the SQL string.

## better-sqlite3

```sh
mkdir quick-start && cd quick-start
npm init -y
npm pkg set type=module
npm i dbtyper better-sqlite3
npm i -D typescript @types/node @types/better-sqlite3
```

`better-sqlite3` is a native module. If it fails to load after the install, npm 11 held back its install script: run `npm install-scripts approve better-sqlite3`.

```json
// tsconfig.json
{
	"compilerOptions": {
		"strict": true,
		"module": "nodenext",
		"noEmit": true,
		"allowImportingTsExtensions": true,
		"skipLibCheck": true,
		"types": ["node"]
	}
}
```

```ts
// migrations/001.do.users.ts
import { migration } from "dbtyper"

export const generateSql = () =>
	migration(`
		create table users (
			id integer primary key,
			email text not null,
			name text
		);
	`)
```

```ts
// src/db.ts
import { sqlMigrations } from "dbtyper"
import type { SqliteSqlDriver } from "dbtyper/sqlite"

export async function createDb(driver: SqliteSqlDriver) {
	return sqlMigrations({ driver })
		.apply((await import("../migrations/001.do.users.ts")).generateSql())
		.database()
}
```

```ts
// src/main.ts
import Database from "better-sqlite3"
import { betterSqlite3Driver } from "dbtyper/sqlite"

import { createDb } from "./db.ts"

const sqlite = new Database(":memory:")
const db = await createDb(betterSqlite3Driver(sqlite))

// Run the same SQL the types came from.
for (const migration of db.migrations) sqlite.exec(migration.source)

await db.query("insert into users (email, name) values (:email, :name)", { email: "ann@example.com", name: "Ann" })
await db.query("insert into users (email, name) values (:email, :name)", { email: "bob@example.com", name: null })

const rows = await db.query("select id, email, name from users where email = :email", { email: "ann@example.com" })
// rows: { id: number; email: string; name: string | null }[]
for (const row of rows) console.log(row.id, row.email, row.name)

for await (const row of await db.stream("select email from users order by id")) console.log(row.email)

sqlite.close()
```

```sh
npx tsc --noEmit
node src/main.ts
```

```output
1 ann@example.com Ann
ann@example.com
bob@example.com
```

`id integer primary key` is SQLite's rowid: a `number`, never null, and optional in `insert`. To keep the data, open a file instead of `:memory:` and run only the migrations it has not seen yet ([Migrations](./MIGRATIONS.md) has a small runner on `PRAGMA user_version`). Both SQLite drivers are synchronous, so `db.querySync(...)` and `db.streamSync(...)` give the rows without a promise.

## node:sqlite

`node:sqlite` is part of Node.js (22.13 or newer); no driver package is needed.

```sh
mkdir quick-start && cd quick-start
npm init -y
npm pkg set type=module
npm i dbtyper
npm i -D typescript @types/node
```

```json
// tsconfig.json
{
	"compilerOptions": {
		"strict": true,
		"module": "nodenext",
		"noEmit": true,
		"allowImportingTsExtensions": true,
		"skipLibCheck": true,
		"types": ["node"]
	}
}
```

```ts
// migrations/001.do.users.ts
import { migration } from "dbtyper"

export const generateSql = () =>
	migration(`
		create table users (
			id integer primary key,
			email text not null,
			name text
		);
	`)
```

```ts
// src/db.ts
import { sqlMigrations } from "dbtyper"
import type { SqliteSqlDriver } from "dbtyper/sqlite"

export async function createDb(driver: SqliteSqlDriver) {
	return sqlMigrations({ driver })
		.apply((await import("../migrations/001.do.users.ts")).generateSql())
		.database()
}
```

```ts
// src/main.ts
import { DatabaseSync } from "node:sqlite"

import { nodeSqliteDriver } from "dbtyper/sqlite"

import { createDb } from "./db.ts"

const sqlite = new DatabaseSync(":memory:")
const db = await createDb(nodeSqliteDriver(sqlite))

// Run the same SQL the types came from.
for (const migration of db.migrations) sqlite.exec(migration.source)

await db.query("insert into users (email, name) values (:email, :name)", { email: "ann@example.com", name: "Ann" })
await db.query("insert into users (email, name) values (:email, :name)", { email: "bob@example.com", name: null })

const rows = await db.query("select id, email, name from users where email = :email", { email: "ann@example.com" })
// rows: { id: number; email: string; name: string | null }[]
for (const row of rows) console.log(row.id, row.email, row.name)

for await (const row of await db.stream("select email from users order by id")) console.log(row.email)

sqlite.close()
```

```sh
npx tsc --noEmit
node src/main.ts
```

```output
1 ann@example.com Ann
ann@example.com
bob@example.com
```

Both SQLite drivers run only the first statement of a text, so a `query` or `stream` with several statements is a compile error (1932): send each statement in a call of its own ([Dialects](./DIALECTS.md)).

## NestJS

`dbtyper-nest` registers a typed database as a Nest provider. It needs PostgreSQL; the setup is the postgres.js one with a module around it. The NestJS decorators are not plain JavaScript, so this section runs the files with `tsx`.

```sh
mkdir quick-start && cd quick-start
npm init -y
npm pkg set type=module
npm i dbtyper dbtyper-nest postgres@3 @nestjs/common @nestjs/core reflect-metadata rxjs
npm i -D typescript @types/node tsx
```

```json
// tsconfig.json
{
	"compilerOptions": {
		"strict": true,
		"module": "nodenext",
		"noEmit": true,
		"allowImportingTsExtensions": true,
		"skipLibCheck": true,
		"types": ["node"],
		"experimentalDecorators": true
	}
}
```

```ts
// migrations/001.do.users.ts
import { migration } from "dbtyper"

export const generateSql = () =>
	migration(`
		create table users (
			id serial primary key,
			email text not null,
			name text
		);
	`)
```

```ts
// src/db.ts
import { sqlMigrations } from "dbtyper"
import { postgresSqlDriver } from "dbtyper/postgres"
import type { Sql } from "postgres"

export async function createDb(sql: Sql) {
	return sqlMigrations({ driver: postgresSqlDriver({ sql }) })
		.apply((await import("../migrations/001.do.users.ts")).generateSql())
		.database()
}

// The type of the database is whatever the chain returns; no type is written by hand.
export type Db = Awaited<ReturnType<typeof createDb>>
```

A service takes the database with `@InjectDbtyper`:

```ts
// src/users.service.ts
import { Inject, Injectable } from "@nestjs/common"
import { InjectDbtyper } from "dbtyper-nest"

import type { Db } from "./db.ts"

export const DB = "DB"

@Injectable()
export class UsersService {
	constructor(@InjectDbtyper(DB) private readonly db: Db) {}

	async addUser(email: string, name: string | null) {
		await this.db.query("insert into users (email, name) values (:email, :name)", { email, name })
	}

	async findByEmail(email: string) {
		return this.db.query("select id, email, name from users where email = :email", { email })
	}

	async emails() {
		const emails: string[] = []
		for await (const row of await this.db.stream("select email from users order by id")) emails.push(row.email)
		return emails
	}
}
```

The `postgres` client lives in a module of its own, which also closes it when the application shuts down:

```ts
// src/postgres.module.ts
import { Inject, Injectable, Module } from "@nestjs/common"
import postgres from "postgres"

export const POSTGRES = "POSTGRES"

@Injectable()
class PostgresLifecycle {
	constructor(@Inject(POSTGRES) private readonly sql: postgres.Sql) {}

	async onModuleDestroy() {
		await this.sql.end()
	}
}

@Module({
	providers: [
		{ provide: POSTGRES, useFactory: () => postgres(process.env["DATABASE_URL"] ?? "") },
		PostgresLifecycle,
	],
	exports: [POSTGRES],
})
export class PostgresModule {}
```

`DbtyperModule.forRootAsync` builds the database from that client. Its factory also runs the migrations once, as the other quick starts do; a real application leaves that to its migration runner ([Migrations](./MIGRATIONS.md)):

```ts
// src/app.module.ts
import { Module } from "@nestjs/common"
import { DbtyperModule } from "dbtyper-nest"
import type { Sql } from "postgres"

import { createDb } from "./db.ts"
import { POSTGRES, PostgresModule } from "./postgres.module.ts"
import { DB, UsersService } from "./users.service.ts"

@Module({
	imports: [
		DbtyperModule.forRootAsync({
			id: DB,
			imports: [PostgresModule],
			inject: [POSTGRES],
			useFactory: async (sql: Sql) => {
				const db = await createDb(sql)
				for (const migration of db.migrations) await sql.unsafe(migration.source)
				return db
			},
		}),
	],
	providers: [UsersService],
})
export class AppModule {}
```

```ts
// src/main.ts
import "reflect-metadata"

import { NestFactory } from "@nestjs/core"

import { AppModule } from "./app.module.ts"
import { UsersService } from "./users.service.ts"

const app = await NestFactory.createApplicationContext(AppModule, { logger: false })
const users = app.get(UsersService)

await users.addUser("ann@example.com", "Ann")
await users.addUser("bob@example.com", null)

const rows = await users.findByEmail("ann@example.com")
// rows: { id: number; email: string; name: string | null }[]
for (const row of rows) console.log(row.id, row.email, row.name)

for (const email of await users.emails()) console.log(email)

await app.close()
```

```sh
npx tsc --noEmit
DATABASE_URL=postgres://user:password@localhost:5432/dbname npx tsx src/main.ts
```

```output
1 ann@example.com Ann
ann@example.com
bob@example.com
```

`useFactory` may be async; the type of `@InjectDbtyper(DB) db` is the one the chain produced, so `findByEmail` returns typed rows to every caller. The package's own reference is in [dbtyper-nest](../packages/dbtyper-nest/README.md).

## Faster hovers on a long chain

When the chain grows long (a hundred migrations and more), the hover after an edit gets slow, because the editor checks the whole chain again. Add one line to `package.json`:

```json
{
	"scripts": { "prepare": "dbtyper cache" }
}
```

`dbtyper cache` writes a schema cache to `node_modules/dbtyper/cache/index.d.ts`, and the hover after an edit is much faster (on a 200-migration chain, under 0.5 s instead of about 2 s). npm runs `prepare` after each `npm install` and `npm ci`, so the cache is refilled after `npm ci` empties it; after you change a migration, run `npx dbtyper cache` again (or put it in a `postbuild` script). The cache lives in `node_modules`, so there is nothing to commit. It is optional: dbtyper works without it, with the same types, only slower.
