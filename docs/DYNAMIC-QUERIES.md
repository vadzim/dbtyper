# Dynamic queries in plain SQL

dbtyper has no query builder: a query is one SQL string, checked at compile time. The usual "dynamic" needs (an optional filter, a list of ids, a sort column, an optional limit) can be written in SQL itself, with parameters, and dbtyper types them <!-- PARAM-20 … PARAM-25, SEL-38, SEL-41, EXPR-31 -->. The SQL is sent unchanged. The rule behind all of it: a parameter takes the type of the position it is used in <!-- CORE-6 -->; one the SQL tests with `IS NULL` accepts `null`; one with no typed position is error 2405 <!-- CORE-7 -->.

The examples use `users (id integer not null, name text not null, age integer)`. SQLite uses `:name`, `?1`; PostgreSQL `:name` or `$1`.

## Optional filter (both dialects)

```ts
import postgres from "postgres"
import { sqlMigrations } from "dbtyper"
import { postgresSqlDriver } from "dbtyper/postgres"

const db = sqlMigrations({ driver: postgresSqlDriver({ sql: postgres("postgres://localhost/app") }) })
	.apply("create table users (id integer not null, name text not null, age integer)")
	.database()

const all = await db.query("select id, name from users where (:name::text is null or name = :name)", { name: null })
// all: { id: number; name: string }[]

const some = await db.query("select id, name from users where (:name::text is null or name = :name)", { name: "a" })
// some: { id: number; name: string }[]

// @ts-expect-error dbtyper:2509
await db.query("select id, name from users where (:name::text is null or name = :name)", { name: 1 })
```

On SQLite the bare form works:

```ts
import Database from "better-sqlite3"
import { sqlMigrations } from "dbtyper"
import { betterSqlite3Driver } from "dbtyper/sqlite"

const db = sqlMigrations({ driver: betterSqlite3Driver(new Database(":memory:")) })
	.apply("create table users (id integer not null, name text not null, age integer)")
	.database()

const rows = await db.query("select id, name from users where (:name is null or name = :name)", { name: null })
// rows: { id: number; name: string }[]

await db.query("select id, name from users where (:name is null or name = :name)", { name: "a" })
```

- The `IS NULL` test makes the parameter `string | null`, also when the column is `NOT NULL`, also through a cast (`:name::text`, `$1::int`, `CAST(:x AS integer)`). Several optional filters can be combined with `and`.
- **On PostgreSQL write the cast** (or put the typed position first: `(name = :name or :name is null)`). PostgreSQL itself cannot type a bare `$1 IS NULL` that comes first and rejects the query at run time with "could not determine data type of parameter $1" ([PostgreSQL bug report 17166](https://postgresql.org/message-id/17166-c3dd634fbf6f044d%40postgresql.org)). SQLite takes the bare form.
- `name = coalesce(:name, name)` works too: the first argument of `coalesce` (or SQLite's `ifnull`) with a non-null fallback accepts `null` <!-- PARAM-25 -->.

## List of ids

PostgreSQL: `id = any(:ids)` types `:ids` as `readonly number[]` (an empty array is fine; `["a"]` and `1` are 2509). `(:ids::int[] is null or id = any(:ids))` makes the list optional (`ids: null`).

```ts
import postgres from "postgres"
import { sqlMigrations } from "dbtyper"
import { postgresSqlDriver } from "dbtyper/postgres"

const db = sqlMigrations({ driver: postgresSqlDriver({ sql: postgres("postgres://localhost/app") }) })
	.apply("create table users (id integer not null, name text not null, age integer)")
	.database()

const rows = await db.query("select id from users where id = any(:ids)", { ids: [1, 2] })
// rows: { id: number }[]

const optional = await db.query("select id from users where (:ids::int[] is null or id = any(:ids))", { ids: null })
// optional: { id: number }[]

// @ts-expect-error dbtyper:2509
await db.query("select id from users where id = any(:ids)", { ids: ["a"] })
```

SQLite has no array parameter: pass one JSON text and read it with `json_each`:

```ts
import Database from "better-sqlite3"
import { sqlMigrations } from "dbtyper"
import { betterSqlite3Driver } from "dbtyper/sqlite"

const db = sqlMigrations({ driver: betterSqlite3Driver(new Database(":memory:")) })
	.apply("create table users (id integer not null, name text not null, age integer)")
	.database()

const rows = await db.query("select id from users where id in (select value from json_each(:ids))", {
	ids: JSON.stringify([1, 2]),
})
// rows: { id: number }[]
```

`:ids` is `string`; the ids inside the JSON are not checked. `(:ids is null or id in (select value from json_each(:ids)))` makes it optional.

An array for a one-value parameter (`id in (:ids)`, `id = :ids` with `{ ids: [1, 2] }`) is 2512, which names the dialect's list idiom: "Parameter :ids takes one value, not an array; for a list use `id = ANY(:ids)`" (SQLite: "… `id IN (SELECT value FROM json_each(:ids))` with JSON text").

## Sort

Pick the column with `case`, so that the SQL stays static:

```ts
import Database from "better-sqlite3"
import { sqlMigrations } from "dbtyper"
import { betterSqlite3Driver } from "dbtyper/sqlite"

const db = sqlMigrations({ driver: betterSqlite3Driver(new Database(":memory:")) })
	.apply("create table users (id integer not null, name text not null, age integer)")
	.database()

const byName =
	"select id from users order by case :sort when 'name' then name end, case :sort when 'id' then id end desc"

const rows = await db.query(byName, { sort: "name" })
// rows: { id: number }[]

// @ts-expect-error dbtyper:2509
await db.query(byName, { sort: "nme" })
```

- `:sort` is `"name" | "id"`, the union of the literals it is compared with in CASEs (simple or searched: `case when :sort = 'name' then …`); a typo such as `{ sort: "nme" }` is 2509. Integer literals give `1 | 2`. A cast (`case cast(:sort as text) when …`) or any position outside a CASE gives the plain type (`string`).
- A direction is two terms: `case when :dir = 'asc' then name end asc, case when :dir = 'desc' then name end desc` → `dir: "asc" | "desc"`.
- One CASE cannot return columns of different classes (`case :sort when 'name' then name when 'id' then id end` is 2502, as in PostgreSQL): write one CASE per sort key.
- `order by :col` is 2514: it sorts by the parameter's value, a constant, not by a column.

## Limit and offset

```ts
import Database from "better-sqlite3"
import { sqlMigrations } from "dbtyper"
import { betterSqlite3Driver } from "dbtyper/sqlite"

const db = sqlMigrations({ driver: betterSqlite3Driver(new Database(":memory:")) })
	.apply("create table users (id integer not null, name text not null, age integer)")
	.database()

const page = await db.query("select id from users order by id limit :n offset :m", { n: 10, m: 20 })
// page: { id: number }[]

const defaulted = await db.query(
	"select id from users order by id limit coalesce(:limit, 100) offset coalesce(:offset, 0)",
	{ limit: null, offset: null },
)
// defaulted: { id: number }[]
```

`limit :n offset :m` types both as a non-null integer (`number`; SQLite `number | bigint`). `limit coalesce(:limit, 100) offset coalesce(:offset, 0)` accepts `null` for either <!-- PARAM-25 -->, so the default is used. SQLite has no `LIMIT NULL`; `-1` means no limit there.
