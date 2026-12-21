# Reading a dbtyper error

A dbtyper error is an ordinary TypeScript error. There is no build step to run and no log to open: the editor and `tsc --noEmit` show it on the SQL string.

## What an error looks like

When the SQL of a `query`, a `stream` or an `apply` has a problem, TypeScript says that the argument is "not assignable" to a string literal type, and that type is the error:

```ts
import Database from "better-sqlite3"
import { sqlMigrations } from "dbtyper"
import { betterSqlite3Driver } from "dbtyper/sqlite"

const db = sqlMigrations({ driver: betterSqlite3Driver(new Database(":memory:")) })
	.apply("create table users (id integer primary key, email text not null, name text)")
	.database()

// @ts-expect-error dbtyper:2300
await db.query("select id, nme from users")
```

`tsc` reports it as

```text
error TS2345: Argument of type '"select id, nme from users"' is not assignable to parameter of type '"error [dbtyper:2300]: Unknown column nme in SELECT list"'.
```

The part to read is the type on the right: `error [dbtyper:<code>]: <message>`. The **code** is permanent and is what you look up ([Error codes](./ERROR_CODES.md)); the **message** names the table, column or type involved and, where there is one, the fix.

## Where it points

- **At the whole SQL argument**, not at the token inside it. TypeScript cannot put a squiggle on a part of a string literal, so the message is what tells you where: it names the column, table or operand.
- **At the SQL of an `apply`, or the `effect` of `applyUntyped` and `declare`**, when the problem is in a migration.
- **Once.** One `query`, `stream` or `apply` reports the first problem in the text, the leftmost wrong operand inside a statement. Fix it, and the next one shows. The exception is the wrong engine: a construct of the other dialect is reported first wherever it is, because it is the root cause (below).

## The result is `unknown`, so nothing cascades

A query with an error resolves to `unknown`, not to a row type and not to `never`. The error is shown once, at the call; the code that uses the rows is not covered in red.

```ts
import Database from "better-sqlite3"
import { sqlMigrations } from "dbtyper"
import { betterSqlite3Driver } from "dbtyper/sqlite"

const db = sqlMigrations({ driver: betterSqlite3Driver(new Database(":memory:")) })
	.apply("create table users (id integer primary key, email text not null)")
	.database()

// @ts-expect-error dbtyper:2300
const rows = await db.query("select id, nme, emial from users")
// rows: unknown
```

Only `nme` is reported although `emial` is wrong too.

## The ranges

The first digit says what kind of problem it is. The exact ranges, with every code and message, are in [Error codes](./ERROR_CODES.md).

| Codes     | What                                                                                                     |
| --------- | -------------------------------------------------------------------------------------------------------- |
| 1000-1899 | The SQL does not parse: a missing keyword, an unclosed string, a malformed statement                     |
| 1900-1999 | The SQL is for the other engine, an unknown statement, a script that is too long                         |
| 2000-2499 | A statement or a name does not resolve: an unknown table, schema, column or parameter                    |
| 2500-3199 | Types do not fit: a comparison, a value for a column, `NULL` handling, text, numbers, arrays, subqueries |
| 3200-3999 | The SQL is valid but wrong against the schema: duplicates, constraints, `GROUP BY`, functions, DDL       |
| 4000-5499 | More DDL, expressions and data: `CASE`, `CAST`, window functions, operators, `LIMIT`                     |
| 6000-6099 | Untyped migration steps (`applyUntyped`, `declare`)                                                      |
| 6100-6199 | Errors the database object throws at run time; these are not compile errors                              |
| 9999      | An internal error of dbtyper: please report it                                                           |

## The wrong engine: 1900 and 1901

The chain's driver decides the dialect, and every migration and query of that chain is read in it. SQL that exists only in the other engine is not a typo, so it has its own codes: **1900** in a SQLite chain (PostgreSQL-only syntax, such as `::`, `$1`, `ILIKE`, `ARRAY[…]`, `SERIAL`) and **1901** in a PostgreSQL chain (SQLite-only syntax, such as `INSERT OR REPLACE`, `PRAGMA`, backtick identifiers). The message says what to write instead; the full lists are in [Dialects](./DIALECTS.md).

```ts
import postgres from "postgres"
import { sqlMigrations } from "dbtyper"
import { postgresSqlDriver } from "dbtyper/postgres"

const db = sqlMigrations({ driver: postgresSqlDriver({ sql: postgres("postgres://localhost/app") }) })
	.apply("create table users (id integer primary key, email text not null)")
	.database()

// @ts-expect-error dbtyper:1901
await db.query("insert or ignore into users (id, email) values (1, 'a@example.com')")
```

## Valid SQL that dbtyper does not support yet

If the database accepts the SQL and dbtyper reports an error, the SQL may be outside what dbtyper reads. A first word that is no SQL statement at all (`selec`) is 1930, or 1931 with a "did you mean" hint, and says so. For SQL dbtyper does not model, run the statement through the escape hatch and carry on: [Untyped SQL](./UNTYPED.md). Check [Supported SQL](./SUPPORTED-SQL.md) first: it lists what is typed, what is skipped and what is an error.

## Looking a code up

Every active code is on one page, [Error codes](./ERROR_CODES.md), with its name and message, grouped by range. There is no page and no anchor per code. A code that is no longer used is listed at the end of that page and is never given a different meaning.
