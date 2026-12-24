# PostgreSQL and SQLite

dbtyper reads SQL in one dialect at a time. This page says how the dialect is chosen, what happens to SQL of the other engine, and where the two engines differ in what you see in your types.

## The driver decides

The dialect of a chain is the dialect of the driver you give `sqlMigrations`: `postgresSqlDriver` (from `dbtyper/postgres`) reads PostgreSQL, `betterSqlite3Driver` and `nodeSqliteDriver` (from `dbtyper/sqlite`) read SQLite. There is no separate setting. One chain has exactly one dialect: its migrations, its queries and its streams are all read in it, and dbtyper never translates SQL from one dialect to the other; the text you write is the text the driver sends. One program may hold several typed databases of different dialects, each typing its own queries.

A custom driver made with `createDriver` declares its dialect (`"postgres"` or `"sqlite"`); without one, `sqlMigrations` is a compile error.

## SQL of the other engine

SQL that exists only in the other engine is not a typo, so it has its own error code: **1900** in a SQLite chain (PostgreSQL-only SQL) and **1901** in a PostgreSQL chain (SQLite-only SQL). The message names the construct and says what to write instead. When a text holds such a construct and another error, the other-engine error is reported first, because it is the root cause.

```ts
import Database from "better-sqlite3"
import { sqlMigrations } from "dbtyper"
import { betterSqlite3Driver } from "dbtyper/sqlite"

const db = sqlMigrations({ driver: betterSqlite3Driver(new Database(":memory:")) })
	.apply("create table users (id integer primary key, email text not null)")
	.database()

// @ts-expect-error dbtyper:1900
await db.query("select id::text from users")

const rows = await db.query("select cast(id as text) as id from users")
// rows: { id: string }[]
```

<!-- DSEL-5, DSEL-6, DSEL-7, SQLT-53 -->

**1900, PostgreSQL-only constructs in a SQLite chain** include: the `::` cast, `$1` parameters, dollar-quoted strings, `ARRAY[…]` and `T[]` types, `ANY`, `ALL` and `SOME` comparisons, `ILIKE`, `SIMILAR TO`, `DISTINCT ON`, `@>`, `<@` and `&&`, `#>` and `#>>`, `LATERAL`, `LIMIT ALL`, `SERIAL` types, and the statements `CREATE TYPE`, `DROP TYPE`, `CREATE SCHEMA`, `CREATE EXTENSION` and `GRANT`.

**1901, SQLite-only constructs in a PostgreSQL chain** include: backtick-quoted identifiers, `INSERT OR REPLACE`, `INSERT OR IGNORE` and `INSERT OR …`, `REPLACE INTO`, `INDEXED BY` and `NOT INDEXED`, and the `PRAGMA` statement.

```ts
import postgres from "postgres"
import { sqlMigrations } from "dbtyper"
import { postgresSqlDriver } from "dbtyper/postgres"

const db = sqlMigrations({ driver: postgresSqlDriver({ sql: postgres("postgres://localhost/app") }) })
	.apply("create table users (id integer primary key, email text not null)")
	.database()

// @ts-expect-error dbtyper:1901
await db.query("replace into users (id, email) values (1, 'a@example.com')")

await db.query(
	"insert into users (id, email) values (1, 'a@example.com') on conflict (id) do update set email = excluded.email",
)
```

The untyped methods never check the dialect ([Untyped SQL](./UNTYPED.md)).

## The two engines side by side

|                                   | SQLite                                                                                                                                            | PostgreSQL                                                                                  |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| Type names                        | any name; its affinity decides the type (`INT` anywhere in it is an integer, `CHAR`, `CLOB` or `TEXT` is text, no name is any value)              | the named type: `integer`, `text`, `timestamptz`, enums, domains, arrays                    |
| Integers in rows                  | `number`; `bigint` in big-integer mode                                                                                                            | `number` up to 32 bits, `bigint` columns are `string` (or `bigint` with `{ bigint: true }`) |
| Parameters                        | `:name`, `?` and `?1`; not `$1`                                                                                                                   | `:name` and `$1`; not `?` (`?` is a JSON operator there)                                    |
| Default schema                    | `main` (and `temp`); there is no `CREATE SCHEMA`                                                                                                  | `public`, which exists from the start, so no `create schema public`                         |
| Row identity                      | `INTEGER PRIMARY KEY` is the rowid: not null, optional in `insert`; `rowid` is selectable                                                         | `serial` or an identity column is not null and optional in `insert`                         |
| Strictness                        | a column accepts any value; types are by affinity unless the table is `STRICT`, which allows only `INT`, `INTEGER`, `REAL`, `TEXT`, `BLOB`, `ANY` | a column has the type it was declared with                                                  |
| JSON                              | a `json` column is text: `string`                                                                                                                 | `json` and `jsonb` are `JsonValue`                                                          |
| Dates and times                   | `date`, `datetime`, `timestamp`, `time` are `string` (the text SQLite stores)                                                                     | `date`, `timestamp`, `timestamptz` are `Date`; `time` and `interval` are `string`           |
| Booleans                          | integers 0 and 1: `number`                                                                                                                        | `boolean`                                                                                   |
| Arrays, enums                     | none                                                                                                                                              | `T[]` is `readonly T[]`; an enum is the union of its labels                                 |
| Several statements in one `query` | a compile error (1932): both SQLite drivers run only one statement per call                                                                       | allowed                                                                                     |

<!-- DOC-13, SQLT-6, SQLT-13, SQLT-15, SCHEMA-27, PARAM-3, SQLT-Q1 -->

### Type names and affinity (SQLite)

SQLite gives a column an affinity from the _name_ of its declared type, and dbtyper types the column the same way: a name containing `INT` is an integer; else one containing `CHAR`, `CLOB` or `TEXT` is text; else `BLOB` or no type is a blob (any value for "no type"); else `REAL`, `FLOA` or `DOUB` is a real; else the column is numeric, and a numeric column holds numbers and text, so it is `number | string`. A few names that SQLite stores as text in practice are typed `string` whatever their affinity: `DATE`, `DATETIME`, `TIMESTAMP`, `TIME`, `JSON`.

```ts
import Database from "better-sqlite3"
import { sqlMigrations } from "dbtyper"
import { betterSqlite3Driver } from "dbtyper/sqlite"

const db = sqlMigrations({ driver: betterSqlite3Driver(new Database(":memory:")) })
	.apply(
		`
		create table samples (
			id integer primary key,
			label varchar(40) not null,
			amount decimal(10, 2),
			taken datetime,
			payload json,
			flag boolean
		)
	`,
	)
	.database()

const rows = await db.query("select id, label, amount, taken, payload, flag from samples")
// rows: { id: number; label: string; amount: number | string | null; taken: string | null; payload: string | null; flag: number | null }[]
```

In a `STRICT` table only `INT`, `INTEGER`, `REAL`, `TEXT`, `BLOB` and `ANY` are allowed. Everything else is an error there (1910).

SQLite does not enforce the declared types of a table that is not `STRICT`; dbtyper does check the values of an `insert` or `update` against them ([What is typed](./TYPING.md)).

### The default schema

In PostgreSQL the schema `public` exists in every database, and a chain starts with it: the first migration may be a plain `create table`. `create schema public` is an error (3200) because it exists, and `create schema if not exists public` does nothing. A `defaultSchema` other than `public` must be created by a migration. SQLite has no schemas: a chain starts with `main` (the default) and `temp`, and `main.users` and `temp.users` qualify a table.

### Big integers

Both engines can return 64-bit integers that do not fit a `number` exactly. PostgreSQL's `bigint` is typed `string`, because that is what the `postgres` client returns by default; if your client parses `int8` to `BigInt`, create the driver with `postgresSqlDriver({ sql, bigint: true })` and the type becomes `bigint`. SQLite's integers are `number`; create the driver in big-integer mode (`betterSqlite3Driver(db, { bigint: true })` or `nodeSqliteDriver(db, { bigint: true })`, which turn on `safeIntegers` and `readBigInts`) and every integer is a `bigint`. Match the option to the way your driver is configured: the type states what the driver returns, and dbtyper does not change the driver's behaviour for you.

```ts
import postgres from "postgres"
import { sqlMigrations } from "dbtyper"
import { postgresSqlDriver } from "dbtyper/postgres"

const sql = postgres("postgres://localhost/app", { types: { bigint: postgres.BigInt } })

const db = sqlMigrations({ driver: postgresSqlDriver({ sql, bigint: true }) })
	.apply("create table counters (id integer primary key, hits bigint not null)")
	.database()

const rows = await db.query("select id, hits from counters")
// rows: { id: number; hits: bigint }[]
```

### JSON and dates

In SQLite a `json` column is text and a date column is text, so both are `string` in the row; JSON is parsed by you (`JSON.parse`), or you declare the shape of the column and use `parseJsonText`. In PostgreSQL a `json` or `jsonb` column is `JsonValue` (or the shape you declare), and `date` and `timestamp` columns are `Date` objects. See [What is typed](./TYPING.md) for the shapes.
