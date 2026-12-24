# dbtyper

> No database, no codegen, no CI step: just `tsc`. Write plain SQL, get fully typed rows.

`dbtyper` is a compile-time SQL parser written in the TypeScript type system. It parses SQL string literals against a schema built from your migration chain and turns query results into TypeScript types.

```typescript
import postgres from "postgres"
import { sqlMigrations } from "dbtyper"
import { postgresSqlDriver } from "dbtyper/postgres"

const db = sqlMigrations({ driver: postgresSqlDriver({ sql: postgres("postgres://localhost/app") }) })
	.apply(
		`
		create schema auth;
		create table auth.users (id uuid primary key, display_name text, email text not null);
	`,
	)
	.database()

const rows = await db.query(`
    SELECT id, display_name as name, email FROM auth.users
`)
// rows: Array<{ id: string; name: string | null; email: string }>
```

`name` is `string | null` because `auth.users.display_name` is declared without `NOT NULL` in the migration; `id` and `email` are `NOT NULL`, so they are plain `string`.

The SQL string stays the source of truth for which columns appear in the result. Rename a column in a migration and stale query/result usage becomes a TypeScript type error before you run the app. Why this is worth doing: [Why dbtyper](./docs/WHY.md).

## How it compares

What each tool needs before it can give you types for a query (from each tool's own docs and issue tracker):

| Tool            | Needs to produce types                                                                                                                                                                                                                                                            | Source                                                                                                                                                                        |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Prisma TypedSQL | a running database, and `prisma generate --sql`                                                                                                                                                                                                                                   | [docs](https://www.prisma.io/docs/orm/prisma-client/using-raw-sql/typedsql), [Prisma issue 25124](https://github.com/prisma/orm/issues/25124) (open)                          |
| sqlc            | a `sqlc generate` step over `.sql` files; TypeScript output comes from a plugin                                                                                                                                                                                                   | [README](https://github.com/sqlc-dev/sqlc#readme), [sqlc issue 296](https://github.com/sqlc-dev/sqlc/issues/296)                                                              |
| pgtyped         | a running Postgres as "the source of type information", plus its generator                                                                                                                                                                                                        | [README](https://github.com/adelsz/pgtyped#readme)                                                                                                                            |
| SafeQL          | a Postgres server (`databaseUrl`, or a shadow database created from `migrationsDir`)                                                                                                                                                                                              | [docs](https://safeql.dev/guide/getting-started.html)                                                                                                                         |
| TypeSQL         | only the TypeScript compiler (declares `typescript >=7.1.0-0` as a peer dependency); the `DB` schema type is written by hand, taken from Kysely, Drizzle or Prisma, generated from a live database (`typesql introspect`), or derived from migrations written as TypeScript calls | [docs](https://typesql.karsli.net/guide/introduction), [quick start](https://typesql.karsli.net/guide/quick-start), [migrations](https://typesql.karsli.net/guide/migrations) |
| dbtyper         | only `tsc` (types come from your migration chain, in the type system)                                                                                                                                                                                                             | this page                                                                                                                                                                     |

TypeSQL ([ismailkarsli/TypeSQL](https://github.com/ismailkarsli/TypeSQL)) works the same way as dbtyper: SQL string literals are parsed inside the type checker, with no codegen for queries, no database connection and no plugin or transformer. Both need only the compiler, so `tsc --noEmit` checks the queries in either.

We ran both on one Postgres schema (15 tables, 2 enums, 2 views), 43 queries and 5 deliberate mistakes, with TypeSQL 9.2.1 from npm and dbtyper from an unreleased branch, on one machine. Neither tool typed any column as non-null when it can be NULL. The measured differences:

- **Checking the SQL itself: dbtyper caught 5/5 mistakes, with numbered error codes ([docs/ERROR_CODES.md](./docs/ERROR_CODES.md)); TypeSQL caught 3/5.** TypeSQL accepted an enum label that is not a value of the enum (`status = 'sent'`) and a selected column missing from `GROUP BY`; PostgreSQL rejects both at run time. TypeSQL's messages for the three it caught are better worded (PostgreSQL's own wording, a did-you-mean hint, and a wrong argument pointed at on the argument itself).
- **Schema source: dbtyper reads your plain SQL migrations**, so the schema type is the migration chain you already run. TypeSQL's `DB` schema comes from a hand-written type, Kysely, Drizzle or Prisma, a live database (`typesql introspect`), or migrations written as TypeScript calls.
- **TypeScript versions: not used as a difference here.** TypeSQL declares a `typescript >=7.1.0-0` peer dependency, but its benchmark type-checked identically on TypeScript 5.9.3 and 7.0.2.
- **Query coverage: TypeSQL typed more.** It typed 30/30 main queries and 13/13 soundness traps; dbtyper typed 28/30 and 12/13. dbtyper does not yet support correlated subqueries in the select list or `LEFT JOIN LATERAL` (it reports an error), and types `json_build_object` and `json_agg` as `JsonValue` where TypeSQL gives the object or array shape. TypeSQL's types were exact on 79 of 80 columns, dbtyper's on 70 of 76; the rest were wider, never unsound.
- **Speed: TypeSQL was faster.** On TypeScript 7.1 the whole benchmark checked in 0.21 s (TypeSQL) against 0.30 s (dbtyper), the median of 5 runs of `tsc --extendedDiagnostics` ("Check time"; TypeScript 7.1.0-beta, TypeSQL 9.2.1, dbtyper track A at `dc27482c`; the runs of one tool spanned about 0.20–0.22 s and 0.30–0.32 s, and the same laptop varies by ±20–30% between sessions: an earlier session measured 0.23 s and 0.33 s on `8c2c442`), and 0.64 million type instantiations against 0.90 million, and a warm editor hover took 85 ms against 140 ms (scripted client, not VS Code; measured earlier on `59c3988`, not re-run).
- **Other: TypeSQL** also covers MySQL and MariaDB, has a VS Code extension with completions, and ships adapters for pg, postgres.js, SQLite and Effect. dbtyper covers PostgreSQL and SQLite, and has been run on a real 189-migration schema (Signal Desktop's).

The two mistakes TypeSQL accepted, as dbtyper reports them:

```typescript
import postgres from "postgres"
import { sqlMigrations } from "dbtyper"
import { postgresSqlDriver } from "dbtyper/postgres"

const db = sqlMigrations({ driver: postgresSqlDriver({ sql: postgres("postgres://localhost/app") }) })
	.apply(
		`
		create type invoice_status as enum ('draft', 'paid');
		create table invoices (id integer primary key, status invoice_status not null, customer text not null);
	`,
	)
	.database()

// @ts-expect-error dbtyper:2511
await db.query("select id from invoices where status = 'sent'")

// @ts-expect-error dbtyper:3403
await db.query("select customer, status, count(*) from invoices group by customer")
```

The benchmark was written by the dbtyper side; its limits are one schema, PostgreSQL only, one machine and 43 queries.

dbtyper does not claim to do everything these tools do. It is alpha, and covers the SQL listed in [Supported SQL](./docs/SUPPORTED-SQL.md).

### CI recipe

There is no generate step to keep fresh and no database to start. Type-checking the project is checking the queries:

```sh
tsc --noEmit
```

## Install

```sh
npm i dbtyper
npm i postgres                            # PostgreSQL driver (postgres.js, ^3.4 || ^4; create a 4 client with `{ infer: true }`)
npm i better-sqlite3 @types/better-sqlite3  # or the SQLite driver (>=11); node:sqlite needs no package
```

Both drivers are optional peer dependencies: install the one you use. `better-sqlite3` is a native module; npm 11 holds back install scripts, so if it fails to load run `npm install-scripts approve better-sqlite3`.

- **SQLite** 3.44 or newer, whichever driver you use. <!-- SQLT-1 -->
- **Node.js** 22.13 or newer (`engines`: `node:sqlite` is available without a flag from 22.13); the package is ESM-only.
- **TypeScript** 7.0 or newer, the native compiler (`tsc` and its language server; [Editor speed](#editor-speed)). <!-- PKG-1 -->
- Use `"strict": true` and `"module": "nodenext"` in `tsconfig.json`.

Step by step, from an empty folder to a typed row, for each driver: [Quick start](./docs/QUICK-START.md).

A long migration chain makes the hover after an edit slow: the editor checks the whole chain again. One line in your `package.json` makes it much faster:

```json
{
	"scripts": { "prepare": "dbtyper cache" }
}
```

`dbtyper cache` writes a schema cache to `node_modules/dbtyper/cache/index.d.ts`, so the editor skips every migration it already knows: the hover after an edit on a 200-migration chain goes from about 2 s to under 0.5 s. npm runs `prepare` after each `npm install` and `npm ci`, which refills the cache (`npm ci` empties it); run `npx dbtyper cache` again after you change a migration, or put the same command in a `postbuild` script. The cache lives in `node_modules`: there is nothing to commit. It is optional: without it everything still works and types the same, only slower; a stale cache is only slower, never wrong.

### What `.apply()` does

`.apply(sql)` only adds the migration to the **type** of the schema. It never touches a database: no `CREATE TABLE` is run. Running the migrations is your job (a migration runner, or `exec` of the same SQL, as in the SQLite snippet below; `db.migrations` lists the SQL of the chain, in order). If you apply a migration to the type but do not run it, the queries compile and fail at run time (`no such table: users`). [Migrations](./docs/MIGRATIONS.md) shows how one list of migration modules feeds both the chain and the runner.

## Setup

### PostgreSQL

The chain is the migrations your application runs; the first statement of a PostgreSQL chain may be a plain `create table`, because the schema `public` exists from the start. Connect with the Postgres driver and query with plain SQL:

```typescript
import postgres from "postgres"
import { sqlMigrations } from "dbtyper"
import { postgresSqlDriver } from "dbtyper/postgres"

const sql = postgres("postgres://user:password@localhost:5432/app")

// The SQL of each migration: in a project, one module per migration (see Migrations).
const createUsers = `create table users (id serial primary key, email text not null, display_name text)`
const createAgenda = `create table agenda (id serial primary key, user_id integer not null references users (id), title text not null)`

const db = sqlMigrations({ driver: postgresSqlDriver({ sql }) })
	.apply(createUsers)
	.apply(createAgenda)
	.database()

// Types only: run the same SQL with your migration runner (see "What `.apply()` does").
for (const migration of db.migrations) await sql.unsafe(migration.source)

const rows = await db.query(`
    SELECT agenda.*, email, display_name
    FROM users
    LEFT JOIN agenda ON users.id = agenda.user_id
    ORDER BY email
`)
// rows: Array<{ id: number | null; user_id: number | null; title: string | null; email: string; display_name: string | null }>

await sql.end()
```

### SQLite

The same chain works for SQLite: pass a SQLite driver and the chain is parsed as SQLite (type affinity names, `?` parameters, `INSERT OR …`, the SQLite function catalog).

```typescript
import Database from "better-sqlite3"
import { sqlMigrations } from "dbtyper"
import { betterSqlite3Driver } from "dbtyper/sqlite"

// One list of migrations feeds both the type and the database.
const createUsers = `create table users (id integer primary key, email text not null)`

const sqlite = new Database(":memory:")

// 1. Types only: .apply() adds the statement to the schema type; it does not run it.
const db = sqlMigrations({ driver: betterSqlite3Driver(sqlite) })
	.apply(createUsers)
	.database()

// 2. Run the same SQL yourself. Without this line `db.query` throws "no such table: users".
sqlite.exec(createUsers)

await db.query(`insert into users (id, email) values (1, 'a@example.com')`)
const rows = await db.query(`select id, email from users`)
// rows: Array<{ id: number; email: string }>
```

`nodeSqliteDriver` does the same for `node:sqlite`; there, as with `better-sqlite3`, more than one statement in a `query` or `stream` is a compile error (both drivers run only the first). The default schema of a SQLite chain is `main`. Syntax of the other engine is a compile error with its own code (1900, 1901): [PostgreSQL and SQLite](./docs/DIALECTS.md).

Both SQLite drivers are synchronous, so a SQLite database also has `querySync` and `streamSync`: the same checks, types and parameters as `query` and `stream`, without promises (`const rows = db.querySync("select id from users")`, `for (const row of db.streamSync(…))`). A PostgreSQL database has neither; a `createDriver` driver gets them by declaring `synchronous: true` in its config and passing `querySync` (and optionally `streamSync`).

See [Supported SQL](./docs/SUPPORTED-SQL.md).

### Schema chosen at run time (PostgreSQL)

A library whose user picks the schema writes the quoted placeholder `"$schema"` where the schema goes. It is typed as an ordinary schema, and `db.withSchema(name)` replaces it with the quoted name before the driver gets the SQL:

```typescript
import postgres from "postgres"
import { sqlMigrations } from "dbtyper"
import { postgresSqlDriver } from "dbtyper/postgres"

const sql = postgres("postgres://user:password@localhost:5432/app")
const tenantName = "tenant_a"

const db = sqlMigrations({ driver: postgresSqlDriver({ sql }) })
	.apply(`create schema if not exists "$schema"; create table "$schema".checkpoints (id integer not null)`)
	.database()

const tenant = db.withSchema(tenantName) // any string; `db` itself is unchanged
for (const m of tenant.migrations) await sql.unsafe(m.source) // sources with "tenant_a" in place of "$schema"
const rows = await tenant.query(`select id from "$schema".checkpoints`) // sends: select id from "tenant_a".checkpoints
// rows: Array<{ id: number }>
```

Strings, comments and other quoted names are left alone. On `db` (no `withSchema`) such a query rejects with `dbtyper:6101`; an empty name, one over 63 bytes or one with U+0000 throws `dbtyper:6100`; `"$schema"` naming a table, column, alias or anything but a schema is compile error `dbtyper:2223`. SQLite has no `withSchema`.

### Transactions

```typescript
import postgres from "postgres"
import { sqlMigrations } from "dbtyper"
import { postgresSqlDriver } from "dbtyper/postgres"

const db = sqlMigrations({
	driver: postgresSqlDriver({ sql: postgres("postgres://user:password@localhost:5432/app") }),
})
	.apply(`create table users (id serial primary key, name text not null)`)
	.database()
const name = "ann"

const id = await db.transaction(async tx => {
	const [user] = await tx.query("insert into users (name) values (:name) returning id;", { name })
	await tx.transaction(t2 => t2.query("update users set name = upper(name);")).catch(() => {}) // a savepoint
	return user?.id
})
```

`fn` gets `tx`, typed as `db` (`Transaction<typeof db>`; a function taking `Queryable<typeof db>` runs on both). The transaction commits when `fn` resolves and rolls back when it throws, and `transaction` rejects with that same error; throwing is the way to roll back. `tx.transaction(fn)` is a savepoint that rolls back alone. Options: PostgreSQL `{ isolation?: "read committed" | "repeatable read" | "serializable", readOnly?: boolean }`, SQLite `{ mode?: "deferred" | "immediate" | "exclusive" }`. Inside `fn`, use `tx`: a call on `db` there rejects, and so does a call on a `tx` whose `fn` has settled. On PostgreSQL each transaction gets a connection of its own, and `tx.stream` reads through a cursor of it, so other calls on `tx` may run while the stream is read; on SQLite a call on `db` from outside waits until the open transaction ends (`querySync` / `streamSync` throw instead). A `createDriver` driver may give `transaction(options, fn)`; without it `db.transaction` rejects.

### Driver behaviour

- Parameters the SQL does not use are dropped by the drivers before the statement is sent (extra parameters compile, as the engines would reject them at run time).
- `stream` of a statement that returns no rows rejects, on every driver; use `query` for it.
- better-sqlite3 runs one statement at a time per connection: calling `db.query(…)` while a `stream` is still being read (inside `for await (… of await db.stream(…))`) throws "This database connection is busy executing a query". Read the stream to its end first, or use `node:sqlite`, which allows it.
- `node:sqlite` without big-integer mode throws `RangeError: Value is too large to be represented as a JavaScript number` for `random()` and for an integer literal over 2^53, although both are typed `number`; create the driver with `{ bigint: true }` when a query can return such a value.

## Adopting dbtyper in an existing project

### Import a migration history

<!-- IMP-1, IMP-10, IMP-16 -->

`npx dbtyper import <format> <source> [--out <dir>] [--dialect postgres|sqlite] [--check]` turns the migration history of another tool into dbtyper migration modules and a chain file, `db/dbtyper/index.ts` by default; it needs no database. The formats: `prisma`, `drizzle`, `flyway`, `liquibase-sql`, `sql` (numbered `.sql` files, golang-migrate, dbmate, goose, Atlas), `dump` (one `pg_dump --schema-only` or SQLite `.schema` file) and `typeorm` (literal `queryRunner.query(…)` SQL only). A migration dbtyper does not type becomes an untyped step, and the report printed at the end says which statement to fix first. Running the import again on the same source changes no file; new migrations add modules, and a module you edited by hand is left alone. `--check` writes nothing and exits 1 when the output is out of date: run it in CI while the old tool still runs the migrations.

The import does not read code-DSL histories. Turn them into what it reads first:

| Tool                    | Command                                                                                                                                                              | Then                                                          |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| Django                  | `python manage.py sqlmigrate <app> <migration> > sql/<NNNN>_<migration>.sql`, for each migration, `NNNN` one sequence over all apps in `showmigrations --plan` order | `npx dbtyper import sql sql --dialect postgres`               |
| Alembic                 | `alembic upgrade head --sql > sql/0001_alembic.sql` (offline mode)                                                                                                   | `npx dbtyper import sql sql --dialect postgres`               |
| Liquibase XML/YAML      | `liquibase update-sql --changelog-file=changelog.xml > sql/0001_liquibase.sql`                                                                                       | `npx dbtyper import sql sql --dialect postgres`               |
| node-pg-migrate         | `npx node-pg-migrate up --dry-run > sql/0001_node_pg_migrate.sql`                                                                                                    | `npx dbtyper import sql sql --dialect postgres`               |
| Rails                   | `bin/rails db:schema:dump` with `config.active_record.schema_format = :sql` (writes `db/structure.sql`)                                                              | `npx dbtyper import dump db/structure.sql --dialect postgres` |
| Knex, Sequelize, Kysely | migrate a database, then `pg_dump --schema-only "$DATABASE_URL" > schema.sql` (SQLite: `sqlite3 app.db .schema > schema.sql`)                                        | `npx dbtyper import dump schema.sql --dialect postgres`       |

## Editor speed

<!-- LIM-20 -->

On a project with 40 tables, 200 migration files, a 30-line report query and 20 CRUD queries, hovering a query after editing it takes at most 2 s (about 1.2-1.3 s measured), and the editor server stays under 1.5 GB (0.9-1.0 GB). These are the figures of a laptop. The CI job `editor-budget` (`npm run bench:editor:check`) runs the same check on a slower shared runner, so it scales the time limits by a factor measured in the job (`--calibrate`); it fails a change over those scaled limits, not over the figures above.

## Type-check cost

<!-- LIM-19 -->

Type-checking is budgeted in instantiations of `tsgo` (a check run on one thread); the time of the same check is printed beside them. CI fails a change that goes over a figure, or raises one by more than 5% over the committed baseline.

| Case                                                                                                     | Instantiations | Check time |
| -------------------------------------------------------------------------------------------------------- | -------------: | ---------: |
| One typical query (up to 60 tokens: a join, three conditions, two parameters) on 20 tables of 10 columns |         20,000 |      50 ms |
| A large schema: 200 tables of 10 columns in 50 `apply` steps, once per file                              |      3,500,000 |   4,000 ms |
| One 1,000-token statement                                                                                |      3,000,000 |   2,000 ms |

## Limits of a long migration chain

<!-- LIM-3 -->

A chain of up to 500 `apply` steps types correctly, and so do queries against its final schema, in both dialects (LIM-3). Past that dbtyper reports no error: the check only gets slower, faster than the chain grows (TypeScript 7 still types about 9,000 steps on PostgreSQL and 11,000 on SQLite). The remedy is to squash older migrations into one, or split the chain.

## Documentation

- [Why dbtyper](./docs/WHY.md): the problem and the approach.
- [Quick start](./docs/QUICK-START.md): one per driver, from an empty folder to a typed row.
- [What is typed, and what is not](./docs/TYPING.md): what is checked at compile time, the type map per driver, the deliberate lints.
- [Reading a dbtyper error](./docs/ERRORS.md) and the list of every [error code](./docs/ERROR_CODES.md).
- [Untyped SQL](./docs/UNTYPED.md): `queryUntyped` and `applyUntyped`, for SQL dbtyper does not support yet and for gradual adoption.
- [PostgreSQL and SQLite](./docs/DIALECTS.md): how the dialect is chosen and where the engines differ.
- [Migrations](./docs/MIGRATIONS.md): the migration chain and recipes for migration runners.
- [Dynamic queries](./docs/DYNAMIC-QUERIES.md): optional filters, id lists, sorting and limits in plain SQL.
- [Supported SQL](./docs/SUPPORTED-SQL.md): what is typed, skipped or an error, per statement and construct.
- [NestJS package](./packages/dbtyper-nest/README.md), and the examples: [plain Postgres](./examples/typed-postgres/README.md), [SQLite with better-sqlite3](./examples/typed-sqlite-better/README.md), [SQLite with node:sqlite](./examples/typed-sqlite-node/README.md), [NestJS](./examples/nest-postgres/README.md).

`queryUntyped` and `streamUntyped` are available for gradual adoption and SQL features the parser does not support yet.

Not production ready yet. It is still alpha. The types shown in the PostgreSQL examples are the alpha's as-built types, checked against a real PostgreSQL; the few places where the alpha does not type an example yet are marked in the tests.

## Contributing

To develop dbtyper itself (Node 26), see [SETUP.md](./SETUP.md).
Run `npm run test:fast` on every change (about 50 s: type check of `src` plus the runtime tests; `-- test/x.test-d.ts` adds a type check of that file); `npm run gate` runs the full suite once before delivery ([docs/TESTING.md](./docs/TESTING.md)).
