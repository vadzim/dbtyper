# Untyped SQL: the escape hatches

dbtyper never blocks you. SQL it does not support yet, or code you are moving over gradually, can run without being typed. Each escape hatch is explicit, by name, so you can find every use of it: an untyped query is never a silent fallback.

|             | Typed             | Untyped                                    |
| ----------- | ----------------- | ------------------------------------------ |
| A query     | `query`, `stream` | `queryUntyped`, `streamUntyped`            |
| A migration | `apply`           | `applyUntyped` (and `declare`, types only) |

## When to use it

- **SQL dbtyper does not read yet**: a construct the parser does not support (see [Supported SQL](./SUPPORTED-SQL.md)), a statement it does not model, an extension's syntax. A statement dbtyper reports as an error although the database accepts it is a reason to use the escape hatch for that one statement, and to report it.
- **Gradual adoption**: keep the queries of an existing codebase as they are, move them to `query` one at a time.
- **SQL built at run time**: a text that is not a string literal cannot be typed (it is error 2120, which points here).

## `queryUntyped` and `streamUntyped`

They take any string, never parse it, and run it exactly as `query` and `stream` do. The rows are `Record<string, unknown>`: reading a column gives `unknown`, so narrow or cast it before you use it. A row is never `any`.

```ts
import postgres from "postgres"
import { sqlMigrations } from "dbtyper"
import { postgresSqlDriver } from "dbtyper/postgres"

const db = sqlMigrations({ driver: postgresSqlDriver({ sql: postgres("postgres://localhost/app") }) })
	.apply("create table users (id integer primary key, email text not null)")
	.database()

const rows = await db.queryUntyped("select * from users tablesample system (10)")
// rows: Record<string, unknown>[]

for (const row of rows) {
	const id = typeof row["id"] === "number" ? row["id"] : 0
	console.log(id)
}

const parameterised = await db.queryUntyped("select * from users where id = :id", { id: 1 })
// parameterised: Record<string, unknown>[]

for await (const row of await db.streamUntyped("select * from users")) console.log(row["email"] as string)
```

- The dialect is not checked either: a PostgreSQL-only construct in a SQLite chain is sent to the database as it is, and the database answers.
- Parameters are an object (`{ id: 1 }`, for `:id`); they are bound exactly as `query` binds them, but nothing checks that they match the SQL.
- To get a type back, cast at the edge (`row["id"] as number`), narrow with a type guard, or validate with a schema library. dbtyper does not validate rows.

## `applyUntyped`: a migration dbtyper cannot read

A migration that uses something outside the supported SQL (a partitioned table, an R-Tree virtual table, a `DO` block, a trigger) does not break the chain. Put it in an untyped step and say, as DDL dbtyper does understand, what the step does to the schema:

```ts
import postgres from "postgres"
import { sqlMigrations } from "dbtyper"
import { postgresSqlDriver } from "dbtyper/postgres"

const db = sqlMigrations({ driver: postgresSqlDriver({ sql: postgres("postgres://localhost/app") }) })
	.apply("create table users (id integer primary key, email text not null)")
	.applyUntyped("create table events (id integer not null, at timestamptz not null) partition by range (at)", {
		effect: "create table events (id integer not null, at timestamptz not null)",
		name: "002",
	})
	.applyUntyped("create function touch() returns trigger language plpgsql as $$ begin return new; end $$")
	.database()

const rows = await db.query("select id, at from events")
// rows: { id: number; at: Date }[]
```

- `sql` is never read. It is listed in `db.migrations` as `{ source: sql, path: name }` and your migration runner runs it as written.
- `effect` is the DDL that gives the schema after the step, written in the chain's dialect and checked like any other DDL (a `create table`, `alter table`, `create type`). It is never sent to the database. Without an `effect`, the schema after the step is the schema before it: right for a trigger, a function or a data fix.
- An `effect` must be a string literal (or a `migration(...)` of one), must not select or write rows, and must have at least one statement; errors in it are reported on the `effect` property.
- **dbtyper trusts the effect.** It never compares it with the SQL or with the database, so an effect that misstates the SQL gives types that do not match the database, with no error. Keep the effect next to the SQL in one migration module, and test the result against a real database.

A migration module for a step like this exports both parts through `migration(...)`:

```ts
// migrations/003.do.spots.ts
import { migration } from "dbtyper"

export const generateSql = () => migration(`create virtual table spots using rtree(id, min_x, max_x);`)
export const effect = () => migration(`create table spots (id integer, min_x real, max_x real);`)
```

The chain then reads `applyUntyped(m.generateSql(), { effect: m.effect(), name: "003" })`. See [Migrations](./MIGRATIONS.md).

## `declare`: types only

`declare(effect)` changes the schema's type and records nothing, so nothing is run. It is how a project with a long history adopts dbtyper: declare the current schema once, then apply the new migrations on top.

```ts
import Database from "better-sqlite3"
import { sqlMigrations } from "dbtyper"
import { betterSqlite3Driver } from "dbtyper/sqlite"

const currentSchema = `
	create table users (id integer primary key, email text not null);
	create table posts (id integer primary key, user_id integer not null, title text not null);
`

const db = sqlMigrations({ driver: betterSqlite3Driver(new Database(":memory:")) })
	.declare(currentSchema)
	.apply("alter table posts add column published integer not null default 0")
	.database()

const rows = await db.query("select id, title, published from posts")
// rows: { id: number; title: string; published: number }[]
```

`declare` may stand anywhere in the chain, for example for tables that an extension creates. If a fresh database must still be created from the dump, use `applyUntyped(dump, { effect: currentSchema })` instead: it is recorded in `db.migrations` and run.
