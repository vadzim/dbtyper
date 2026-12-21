# Why dbtyper

> Write plain SQL. Get fully typed rows. No ORM, no query builder, no code generation.

## The SQL hole in a TypeScript codebase

TypeScript catches mistakes early. Rename a field, change a type, delete a property, and the compiler tells you everywhere it matters. Refactoring is fast, feedback is instant, and the code stays coherent as it grows.

Then there is SQL. SQL queries are plain strings, so the compiler cannot see into them. Rename a column in a migration and, instead of fixing red underlines in seconds, you run the tests for minutes, if you have them, or find out in production.

The usual answer is an ORM or a query builder. It puts a layer of abstraction on top of the database to give the compiler something to check, and the layer costs: a model language to learn, a DSL that covers only part of SQL, queries you can no longer read as SQL, and the surprises that come with hidden joins. Many teams, and the language models that now write much of their code, still prefer to write SQL, because it is readable and everyone knows it.

What is missing is TypeScript for SQL: typed SQL string literals that know your schema and turn each query into a checked statement, so that a schema change is a type error, at once, without running anything.

## What dbtyper does

dbtyper is a SQL parser written in the TypeScript type system. It reads the SQL string literals of your queries at compile time, against a schema that it builds from your migrations, and returns a typed array of rows: no database to connect to, no generated files, no build step beyond `tsc`.

```ts
import postgres from "postgres"
import { sqlMigrations } from "dbtyper"
import { postgresSqlDriver } from "dbtyper/postgres"

const db = sqlMigrations({ driver: postgresSqlDriver({ sql: postgres("postgres://localhost/app") }) })
	.apply(
		`
		create table users (
			id uuid primary key,
			email text not null,
			display_name text
		)
	`,
	)
	.database()

const rows = await db.query("select id, display_name as name, email from users")
// rows: { id: string; name: string | null; email: string }[]
```

The schema is declared once, by the migration chain your application really runs; the types are derived from it, never written a second time. The SQL string says which columns appear in the result. When a migration changes, every query and every use of a result that no longer matches becomes a compile error, in the editor, in the same feedback loop as any other TypeScript change.

```ts
import postgres from "postgres"
import { sqlMigrations } from "dbtyper"
import { postgresSqlDriver } from "dbtyper/postgres"

const db = sqlMigrations({ driver: postgresSqlDriver({ sql: postgres("postgres://localhost/app") }) })
	.apply("create table users (id uuid primary key, email text not null, phone_number text)")
	.database()

// The column was renamed from `phone` to `phone_number` in the migration above.
// @ts-expect-error dbtyper:2300
await db.query("select id, phone from users")
```

## What you give up, and what you get

- **One layer.** With a type-safe raw SQL primitive you do not need the query builder that generates SQL, the ORM that wraps the builder, or the repository that wraps the ORM. You write the `JOIN`; you read the query you wrote.
- **Schema changes propagate.** The boundary between code and database is usually a hole in the type system: migrations run, columns change, and the code finds out at run time. With dbtyper the schema lives in the type system, so a migration is a type-level event.
- **A short feedback loop for people and for models.** A model that writes SQL gets a type error in the same edit, with the code of the error and what is wrong, and can fix the query without running anything. The loop is write, type error, fix; not write, run the tests, crash, reason.
- **Real SQL.** What dbtyper accepts is SQL for PostgreSQL or SQLite as the engine reads it, and the string you wrote is the string the driver sends, unchanged.
- **Gradual adoption.** SQL dbtyper does not read yet never blocks you: `queryUntyped` and `streamUntyped` run it, by name, and you move over one query at a time ([Untyped SQL](./UNTYPED.md)).

What it costs: dbtyper types what it can read. Parts of SQL are not supported yet, and a query that uses one is reported, not guessed ([Supported SQL](./SUPPORTED-SQL.md)). The type checker does the work, so very large chains and queries take editor time; the figures are in the README. It is an alpha.

## What dbtyper is not

- Not an ORM and not a query builder: there is no model layer and no DSL. A "dynamic" query is one SQL string with parameters ([Dynamic queries](./DYNAMIC-QUERIES.md)).
- Not a migration runner: it never runs a migration and never connects to a database to type a query. You keep the runner you have ([Migrations](./MIGRATIONS.md)).
- Not a validator: it types what the driver returns, and does not check values at run time ([What is typed](./TYPING.md)).
- Not a way to avoid learning your database: the SQL is yours, and so are its run-time errors.

## Where to go next

- [Quick start](./QUICK-START.md): from an empty folder to a typed row, per driver.
- [What is typed, and what is not](./TYPING.md).
- [Reading a dbtyper error](./ERRORS.md), and the list of all [error codes](./ERROR_CODES.md).
- [PostgreSQL and SQLite](./DIALECTS.md).
