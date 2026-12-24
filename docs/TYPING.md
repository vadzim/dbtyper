# What is typed, and what is not

dbtyper reads your SQL with the TypeScript compiler. This page says what that covers, what it deliberately leaves alone, and the few places where it is stricter than the database. The examples use `users (id integer primary key, email text not null, age integer, name text)`.

## What is checked at compile time

- **The SQL itself**, in the migration chain (`apply`) and in every `query` and `stream`: syntax, that the tables, columns, functions and types exist, that operands fit each other, that every grouped query selects only grouped columns. A problem is a compile error on the SQL string ([Reading an error](./ERRORS.md)).
- **The row type** of a query: one property per output column, named as the database names it, typed from the column or expression. `select *` expands to the table's columns in their declared order.
- **Nullability**: a column is `T | null` unless it is `NOT NULL` or a primary key; a column of the optional side of a `LEFT JOIN` is `T | null`; an aggregate that can see no row is `T | null`.
- **The parameters**: each `:name`, `?` or `$1` takes the type of the position it is used in, and the call must pass exactly the parameters the SQL uses ([Dynamic queries](./DYNAMIC-QUERIES.md)).
- **The writes**: the values of an `insert` or `update` must fit their columns, and a column that has a default or is generated is optional or forbidden.

```ts
import Database from "better-sqlite3"
import { sqlMigrations } from "dbtyper"
import { betterSqlite3Driver } from "dbtyper/sqlite"

const db = sqlMigrations({ driver: betterSqlite3Driver(new Database(":memory:")) })
	.apply("create table users (id integer primary key, email text not null, age integer, name text)")
	.database()

const rows = await db.query("select id, email, age from users where id = :id", { id: 1 })
// rows: { id: number; email: string; age: number | null }[]

// @ts-expect-error dbtyper:2300
await db.query("select nme from users")
```

## What is not checked

- **Values.** `email` is a `string`; dbtyper does not know that it must look like an address. Rows are not validated at run time: the types describe what the driver returns for the column types in your migrations, and nothing reads the database to confirm it.
- **Errors the database raises at run time**: a unique or foreign-key violation, a division by zero, a check constraint, a lock timeout, a value out of range.
- **That the migrations were run.** The chain only types them (`.apply(sql)` never touches a database). If the database is behind the chain, the queries compile and fail when they run.
- **The result of a statement that has no rows**, the statements dbtyper skips and DDL sent through `query`, below.
- **SQL passed to `queryUntyped` and `streamUntyped`**, and the `sql` of an untyped migration step ([Untyped SQL](./UNTYPED.md)).

## Statements without rows

An `insert`, `update` or `delete` without `RETURNING` resolves to an empty row list, the type `[]`. With `RETURNING` it gives the rows of the returned columns. `stream` takes only statements that return rows.

```ts
import Database from "better-sqlite3"
import { sqlMigrations } from "dbtyper"
import { betterSqlite3Driver } from "dbtyper/sqlite"

const db = sqlMigrations({ driver: betterSqlite3Driver(new Database(":memory:")) })
	.apply("create table users (id integer primary key, email text not null)")
	.database()

const inserted = await db.query("insert into users (email) values (:email)", { email: "a@example.com" })
// inserted: []

const returned = await db.query("insert into users (email) values (:email) returning id", { email: "b@example.com" })
// returned: { id: number }[]
```

<!-- CORE-13 -->

## Skipped statements

dbtyper knows many statements only by their first word. It steps over them up to the next `;`: they are not checked, and they do not change the schema. A migration step that is skipped leaves the chain's types as they were. A `query` of a skipped statement is typed `unknown`, and `stream` of one is a compile error. Skipped are, in both engines, `truncate`, `set`, `show`, `explain`, `vacuum`, `analyze`, `begin`, `commit`, `rollback`, `savepoint`, `values`, and the `create`, `alter` and `drop` forms dbtyper does not model, such as `create trigger`; on PostgreSQL also `grant`, `revoke`, `copy` and `create index`; on SQLite `pragma`.

A first word that is not an SQL statement at all (`selec`) is an error, never a skip.

```ts
import postgres from "postgres"
import { sqlMigrations } from "dbtyper"
import { postgresSqlDriver } from "dbtyper/postgres"

const db = sqlMigrations({ driver: postgresSqlDriver({ sql: postgres("postgres://localhost/app") }) })
	.apply("create table users (id integer primary key, email text not null)")
	.apply("create index users_email on users (email)") // skipped: the schema is unchanged
	.database()

const skipped = await db.query("truncate users")
// skipped: unknown
```

<!-- STMT-18 -->

## DDL passed to `query`

A `create table`, `alter table` or `drop table` that goes through `query` is checked against the schema with the same errors as in the chain, but it does not change the database's type: its result is `unknown`, and later queries do not see the new table. To change the types, put the DDL in a migration of the chain.

```ts
import Database from "better-sqlite3"
import { sqlMigrations } from "dbtyper"
import { betterSqlite3Driver } from "dbtyper/sqlite"

const db = sqlMigrations({ driver: betterSqlite3Driver(new Database(":memory:")) })
	.apply("create table users (id integer primary key, email text not null)")
	.database()

const created = await db.query("create table audit (id integer)")
// created: unknown

// @ts-expect-error dbtyper:2200
await db.query("select id from audit")
```

<!-- SCHEMA-6 -->

## SQL types and TypeScript types

The row type follows what the driver returns, so it depends on the driver.

### PostgreSQL (`postgres` client)

| SQL type                                                                | TypeScript                                                                                    |
| ----------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| `smallint`, `integer`, `real`, `double precision`, `oid`                | `number`                                                                                      |
| `bigint` (`int8`)                                                       | `string`, because the driver returns it as a string; `bigint` with `{ bigint: true }` (below) |
| `numeric`, `decimal`                                                    | `string`                                                                                      |
| `boolean`                                                               | `boolean`                                                                                     |
| `text`, `varchar`, `char`, `name`, `citext`, `uuid`                     | `string`                                                                                      |
| `date`, `timestamp`, `timestamptz`                                      | `Date`                                                                                        |
| `time`, `timetz`, `interval`                                            | `string`                                                                                      |
| `bytea`                                                                 | `Uint8Array`                                                                                  |
| `inet`, `cidr`, `macaddr`, `money`, `xml`, `tsvector`, `tsquery`, `bit` | `string`                                                                                      |
| `json`, `jsonb`                                                         | `JsonValue`, or the shape you declare or the query builds (see below)                         |
| an array `T[]`                                                          | `readonly X[]`, `X` the type of `T`                                                           |
| an enum                                                                 | the union of its labels                                                                       |

<!-- PGT-3 -->

`postgres` 3 returns the string `"NULL"` instead of `null` for a NULL element of a `text[]` or `bigint[]` value (an `int[]` gives `null`), so such an element is typed as the element type but is the text `NULL` at run time.

A column whose type has no TypeScript mapping (an extension type such as `geometry`) can be created, but selecting it is a compile error that suggests a cast (`::text`). dbtyper never changes the configuration of your `postgres` client, so the types are the ones the client returns with its default parsers.

```ts
import postgres from "postgres"
import { sqlMigrations } from "dbtyper"
import { postgresSqlDriver } from "dbtyper/postgres"

const db = sqlMigrations({ driver: postgresSqlDriver({ sql: postgres("postgres://localhost/app") }) })
	.apply("create type mood as enum ('sad', 'ok', 'happy')")
	.apply(
		`
		create table events (
			id bigint primary key,
			price numeric not null,
			at timestamptz not null,
			mood mood,
			tags text[] not null
		)
	`,
	)
	.database()

const rows = await db.query("select id, price, at, mood, tags from events")
// rows: { id: string; price: string; at: Date; mood: "sad" | "ok" | "happy" | null; tags: readonly string[] }[]
```

With the driver option `{ bigint: true }` (`postgresSqlDriver({ sql, bigint: true })`), `bigint` is typed `bigint`. Use it only when your client parses `int8` to `BigInt`; `numeric` stays `string`.

### SQLite

SQLite types a value by its storage class, and a column by its declared type's affinity.

| Declared type                                   | TypeScript                            |
| ----------------------------------------------- | ------------------------------------- |
| contains `INT` (`integer`, `bigint`, `int`)     | `number`                              |
| `real`, `float`, `double`                       | `number`                              |
| contains `CHAR`, `CLOB` or `TEXT`               | `string`                              |
| `blob`                                          | `Uint8Array`                          |
| `numeric`, `decimal`, and any other name        | `number \| string`                    |
| `boolean`                                       | `number` (the drivers return 0 and 1) |
| `date`, `datetime`, `timestamp`, `time`, `json` | `string`                              |
| no declared type, or `any`                      | `number \| string \| Uint8Array`      |

<!-- SQLT-4 -->

In big-integer mode (`betterSqlite3Driver(db, { bigint: true })`, `nodeSqliteDriver(db, { bigint: true })`) every integer is a `bigint` instead of a `number`; `real` stays `number`. A value that may be either, because SQLite hands back the chosen input unchanged (`coalesce(real_col, 0)`, `ifnull`, `iif`, two-argument `max`/`min`, a `CASE` or a `UNION` of an integer and a real), is `number | bigint`; arithmetic with a `real` operand stays `number`. Both SQLite drivers return dates as the text SQLite stores.

```ts
import Database from "better-sqlite3"
import { sqlMigrations } from "dbtyper"
import { betterSqlite3Driver } from "dbtyper/sqlite"

const db = sqlMigrations({ driver: betterSqlite3Driver(new Database(":memory:"), { bigint: true }) })
	.apply("create table counters (id integer primary key, hits integer not null, ratio real not null)")
	.database()

const rows = await db.query("select id, hits, ratio from counters")
// rows: { id: bigint; hits: bigint; ratio: number }[]
```

### JSON

On PostgreSQL a `json` or `jsonb` value is `JsonValue` (any JSON value). Two things give it a shape: JSON built in the query (`json_build_object`, `json_agg`, `to_json`; on SQLite `json_object`, `json_group_array`), and a type you declare for a column with `jsonTypes`. The declared type is trusted as written, like a cast: rows are never validated.

```ts
import postgres from "postgres"
import { jsonType, sqlMigrations } from "dbtyper"
import { postgresSqlDriver } from "dbtyper/postgres"

type Settings = { theme: "dark" | "light"; notifications: boolean }

const db = sqlMigrations({
	driver: postgresSqlDriver({ sql: postgres("postgres://localhost/app") }),
	jsonTypes: { "users.settings": jsonType<Settings>() },
})
	.apply("create table users (id integer primary key, settings jsonb not null)")
	.database()

const rows = await db.query("select id, settings, settings ->> 'theme' as theme from users")
// rows: { id: number; settings: Settings; theme: "dark" | "light" }[]
```

## Where dbtyper is stricter or looser than the database

SQL that the database accepts is accepted, except for the deliberate lints below; SQL it rejects is rejected, except for the one looser case. Each lint says what to write instead.

### A `NULL` literal as an operand

`x = null` is never true in SQL, and `x + null`, `x between 1 and null`, `x like null`, `not null` and `x and null` are `NULL` too. They are almost always a bug, so they are errors in both engines (2701 to 2704, 2603, 2606). Write `is null`.

```ts
import Database from "better-sqlite3"
import { sqlMigrations } from "dbtyper"
import { betterSqlite3Driver } from "dbtyper/sqlite"

const db = sqlMigrations({ driver: betterSqlite3Driver(new Database(":memory:")) })
	.apply("create table users (id integer primary key, age integer)")
	.database()

// @ts-expect-error dbtyper:2704
await db.query("select id from users where age = null")

const rows = await db.query("select id from users where age is null")
// rows: { id: number }[]
```

<!-- EXPR-13 -->

### A value of the wrong type for a SQLite column

SQLite stores any value in any column of a table that is not `STRICT`. dbtyper checks an `insert` or `update` value against the column's type anyway, and it does not compare values of different affinity classes (a text column against a number). Cast, or pass the right type.

```ts
import Database from "better-sqlite3"
import { sqlMigrations } from "dbtyper"
import { betterSqlite3Driver } from "dbtyper/sqlite"

const db = sqlMigrations({ driver: betterSqlite3Driver(new Database(":memory:")) })
	.apply("create table users (id integer primary key, email text not null)")
	.database()

// @ts-expect-error dbtyper:2510
await db.query("insert into users (email) values (1)")

// @ts-expect-error dbtyper:2500
await db.query("select id from users where email = 1")

await db.query("insert into users (email) values (cast(1 as text))")
await db.query("select id from users where email = '1'")
```

<!-- SQLT-43, SQLT-56 -->

### A JSON key the declared type does not have

PostgreSQL and SQLite return `NULL` for a key that is not there. When the left side has a known shape (declared or built), a key that the shape lacks is an error, so a typo does not become a silent `NULL`.

```ts
import postgres from "postgres"
import { jsonType, sqlMigrations } from "dbtyper"
import { postgresSqlDriver } from "dbtyper/postgres"

const db = sqlMigrations({
	driver: postgresSqlDriver({ sql: postgres("postgres://localhost/app") }),
	jsonTypes: { "users.settings": jsonType<{ theme: string }>() },
})
	.apply("create table users (id integer primary key, settings jsonb not null)")
	.database()

// @ts-expect-error dbtyper:2309
await db.query("select settings -> 'thme' from users")

const rows = await db.query("select settings ->> 'theme' as theme from users")
// rows: { theme: string }[]
```

<!-- JSON-12, JSON-14 -->

### SQLite only

These are valid SQL for SQLite that dbtyper does not accept, each with its own code:

| SQL                                                                                                            | Code | Write instead                             |
| -------------------------------------------------------------------------------------------------------------- | ---- | ----------------------------------------- |
| a `SERIAL` column type                                                                                         | 1900 | `integer primary key`                     |
| `create virtual table` of a module dbtyper does not model, `attach`                                            | 1916 | an untyped migration step, `queryUntyped` |
| `alter table` of an FTS5 table (`rename to` too)                                                               | 1916 | drop it and create it again               |
| the table-name column of an FTS5 table outside MATCH, `bm25`, `highlight`, `snippet` and an INSERT column list | 1926 | a declared column                         |
| `regexp` when no `regexp` function is declared                                                                 | 1917 | `like`, `glob`, or declare the function   |
| an output alias in `where` (`select id as x … where x = 1`)                                                    | 2300 | repeat the expression, or use a subquery  |
| a double-quoted word that is no identifier (`"nope"` as a string)                                              | 2300 | single quotes for strings                 |

<!-- SQLT-17, SQLT-24, SQLT-34, SEL-14, DSEL-Q1 -->

### The one looser case: JSON comparison

A `json` or `jsonb` value, like any type dbtyper has no comparison class for, is comparable with anything, so a comparison such as `settings = 'x'` is accepted and left to the database. Cast to a type that has a class (`settings::text`) to have it checked.

<!-- EXPR-Q5 -->

### The `effect` of an untyped migration

An untyped migration step (`applyUntyped`) runs its `sql` unchanged and types the schema by its `effect`, the DDL you state next to it. dbtyper never compares the effect with the SQL or with the database: an effect that does not describe what the SQL does gives types that do not match the database, with no compile error and no run-time error. Keep the effect next to its SQL and test it against a real database ([Untyped SQL](./UNTYPED.md)).

<!-- SCHEMA-37, P-8 -->
