# dbtyper

> No database, no codegen, no CI step: just `tsc`. Write plain SQL, get fully typed rows.

`dbtyper` is a compile-time SQL parser written in the TypeScript type system. It parses SQL string literals against a schema built from your migration chain and turns query results into TypeScript types.

```typescript
const rows = await db.query(`
    SELECT id, display_name as name, email FROM auth.users
`)
// rows: Array<{ id: string; name: string; email: string }>
```

The SQL string stays the source of truth for which columns appear in the result. Rename a column in a migration and stale query/result usage becomes a TypeScript type error before you run the app.

## How it compares

What each tool needs before it can give you types for a query (from each tool's own docs and issue tracker):

| Tool            | Needs to produce types                                                                                                                                                                                                                                                            | Source                                                                                                                                                                        |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Prisma TypedSQL | a running database, and `prisma generate --sql`                                                                                                                                                                                                                                   | [docs](https://www.prisma.io/docs/orm/prisma-client/using-raw-sql/typedsql), [prisma/orm#25124](https://github.com/prisma/orm/issues/25124) (open)                            |
| sqlc            | a `sqlc generate` step over `.sql` files; TypeScript output comes from a plugin                                                                                                                                                                                                   | [README](https://github.com/sqlc-dev/sqlc#readme), [sqlc#296](https://github.com/sqlc-dev/sqlc/issues/296)                                                                    |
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
- **Speed: TypeSQL was faster.** On TypeScript 7.1 the whole benchmark checked in 0.24 s (TypeSQL) against 0.29 s (dbtyper), the median of 3 runs on a laptop with ±20–30% run-to-run noise (bench commit `c47cb96`, dbtyper rc-a `59c3988`), and a warm editor hover took 85 ms against 140 ms (scripted client, not VS Code).
- **Other: TypeSQL** also covers MySQL and MariaDB, has a VS Code extension with completions, and ships adapters for pg, postgres.js, SQLite and Effect. dbtyper covers PostgreSQL and SQLite, and has been run on a real 189-migration schema (Signal Desktop's).

The benchmark was written by the dbtyper side; its limits are one schema, PostgreSQL only, one machine and 43 queries.

dbtyper does not claim to do everything these tools do. It is alpha, and covers the SQL listed in [Supported SQL](./docs/SUPPORTED-SQL.md).

### CI recipe

There is no generate step to keep fresh and no database to start. Type-checking the project is checking the queries:

```sh
tsc --noEmit
```

## Setup

Define your database through migrations:

```typescript
import { sqlMigrations, type SqlDriver } from "dbtyper"
import type { PostgresDriver } from "dbtyper/postgres"

export async function exampleDb(driver: SqlDriver<PostgresDriver>) {
	return sqlMigrations({ driver })
		.apply((await import("../migrations/001.do.schemas.js")).generateSql())
		.apply((await import("../migrations/002.do.users.js")).generateSql())
		.apply((await import("../migrations/003.do.agenda.js")).generateSql())
		.database()
}
```

Connect with the Postgres adapter and query with plain SQL:

```typescript
import postgres from "postgres"
import { postgresSqlDriver } from "dbtyper/postgres"

const db = await exampleDb(postgresSqlDriver({ sql: postgres(connectionString) }))

const rows = await db.query(`
    SELECT
        public.agenda.*,
        email,
        display_name
    FROM auth.users
    LEFT JOIN public.agenda
        ON auth.users.id = public.agenda.user_id
    ORDER BY email
`)
```

### SQLite

The same chain works for SQLite: pass a SQLite driver and the chain is parsed as SQLite (type affinity names, `?` parameters, `INSERT OR …`, the SQLite function catalog).

```typescript
import Database from "better-sqlite3"
import { sqlMigrations } from "dbtyper"
import { betterSqlite3Driver } from "dbtyper/sqlite"

const db = sqlMigrations({ driver: betterSqlite3Driver(new Database("app.db")) })
	.apply(`create table users (id integer primary key, email text not null)`)
	.database()
```

`nodeSqliteDriver` does the same for `node:sqlite`; there, more than one statement in a `query` or `stream` is a compile error, because `node:sqlite` runs only the first. The default schema of a SQLite chain is `main`. Syntax of the other engine is a compile error with its own code (1900, 1901). See [Supported SQL](./docs/SUPPORTED-SQL.md) and [Architecture](./ARCHITECTURE.md).

### Driver behaviour

- Parameters the SQL does not use are dropped by the drivers before the statement is sent (extra parameters compile, as the engines would reject them at run time).
- `stream` of a statement that returns no rows rejects, on every driver; use `query` for it.

## Why

The database boundary is usually a hole in TypeScript's type system. Migrations run, columns change, and string SQL only fails at runtime unless you have enough tests. With `dbtyper`, the schema lives in the type system, so migration changes propagate into query errors during the normal TypeScript feedback loop.

This keeps raw SQL readable while avoiding the usual abstraction stack around it: no ORM model layer, no query-builder DSL, no code generation step.

## Editor speed

Editor speed (LIM-20): on a project with 40 tables, 200 migration files, a 30-line report query and 20 CRUD queries, hovering a query after editing it takes at most 2 s with TypeScript 7 (about 1.2-1.3 s measured) and at most 5 s with TypeScript 6 (about 2.8-3.1 s), and the editor server stays under 1.5 GB (0.9-1.4 GB). CI fails a change over these limits (job `editor-budget`, `npm run bench:editor -- --check`; its time limits scale with a calibration measured on the runner, see DECISIONS.md).

## Limits of a long migration chain

A chain of up to 500 `apply` steps types correctly, and so do queries against its final schema, on TypeScript 6 and 7 in both dialects (LIM-3). On TypeScript 6, beyond about 600 steps, the TypeScript compiler itself overflows its stack (`RangeError: Maximum call stack size exceeded`; measured: fine at 600, crash at 650), before dbtyper can report anything. dbtyper has no error code for this. The remedy is to squash older migrations into one, or split the chain. TypeScript 7 goes on far longer (9000+ steps measured) but gets slower.

## More

- [Architecture and the dialect seam](./ARCHITECTURE.md)
- [Plain Postgres example](./examples/typed-postgres/README.md)
- [NestJS example](./examples/nest-postgres/README.md)

`queryUntyped` and `streamUntyped` are available for gradual adoption and SQL features the parser does not support yet.

Not production ready yet. It is still alpha. The types shown in the PostgreSQL examples are the alpha's as-built types: they are
checked against a real PostgreSQL through the `postgres` driver (PGT-35), and the few places where the alpha does not type a
spec example yet are marked in that test. To run it, start a PostgreSQL and set `DBTYPER_PG_URL`:

```sh
DBTYPER_PG_URL=postgres://postgres:pg@127.0.0.1:55432/postgres node --test test/runtime/pgt-35-checks-real-postgres.test.ts
```

Without the variable the test is skipped.
