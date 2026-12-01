# Dynamic queries in plain SQL

dbtyper has no query builder: a query is one SQL string, checked at compile time. The usual "dynamic" needs (an optional filter, a list of ids, a sort column, an optional limit) can be written in SQL itself, with parameters. This page lists what types **today** (#218; pinned by `test/dialects/dynamic-queries-218.test-d.ts`) and what does not. The rule behind all of it: a parameter takes the type of the position it is used in (CORE-6); one the SQL tests with `IS NULL` accepts `null`; one with no typed position is error 2405 (CORE-7).

The examples use `users (id integer not null, name text not null, age integer)`. SQLite uses `:name`, `?1`; PostgreSQL `:name` or `$1`.

## Optional filter (both dialects)

```ts
await db.query(`select id, name from users where (:name is null or name = :name)`, { name: null }) // all rows
await db.query(`select id, name from users where (:name is null or name = :name)`, { name: "a" })
// { name: 1 } is 2509 "Incompatible value type for parameter :name"
```

- The `IS NULL` test makes the parameter `string | null`, also when the column is `NOT NULL`. The rows are `{ id: number; name: string }`.
- Positional works the same: `($1 is null or age > $1)` (PostgreSQL), `(?1 is null or age > ?1)` (SQLite); several optional filters can be combined with `and`.
- Write the parameter bare. Do not cast it in the test (see below).

## List of ids

PostgreSQL: `id = any(:ids)` types `:ids` as `number[]` (an empty array is fine; `["a"]` and `1` are 2509). Add `or :ids is null` to make the list optional (`ids: null`). `any(:ids::int[])` works as well.

SQLite has no array parameter: pass one JSON text and read it with `json_each`:

```ts
await db.query(`select id from users where id in (select value from json_each(:ids))`, { ids: JSON.stringify([1, 2]) })
```

`:ids` is `string`; the ids inside the JSON are not checked. A `number[]` is 2509. Add `or :ids is null` for an optional list.

## Sort

Pick the column with `case`, so that the SQL stays static:

```ts
;`select id from users order by case when :sort = 'name' then name end, case when :sort = 'age' then age end`
```

- `:sort` is `string`: any value compiles (a typo is not an error); a number is 2509.
- The simple form `case :sort when 'name' then …` is 2405 (the parameter has no type). Write `case cast(:sort as text) when 'name' then …`, which types it as `string` in both dialects.
- A direction flag works: `case when :desc then age end desc, id` with `{ desc: boolean }`.
- Idea for later: type the parameter as the union of the compared literals (`"name" | "age"`).

## Limit and offset

`limit coalesce(:limit, 100) offset coalesce(:offset, 0)` types both parameters as `number`. They are required: see the gap below.

## What does not type well

| Idiom                                                                        | Result today                                                          | Why it matters                                                                         |
| ---------------------------------------------------------------------------- | --------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| `(:name::text is null or name = :name)`, `($1::int is null or age > $1)`     | `{ name: null }` is 2509                                              | the NULL test sees a cast, not a parameter (the pgtyped/sqlx form); leave the cast out |
| `name = coalesce(:name, name)`                                               | `{ name: null }` is 2509 (both dialects)                              | `coalesce` arguments are typed as non-null                                             |
| `limit coalesce(:limit, 100)`, also `coalesce(cast(:limit as integer), 100)` | `{ limit: null }` is 2509 (both dialects)                             | the default can never be used; add a NULL test elsewhere in the query to allow `null`  |
| `case :sort when 'name' then name end`                                       | 2405 "cannot infer the type of parameter :sort; use CAST(:sort AS …)" | no type from a simple CASE operand                                                     |
| sort parameter                                                               | `string`, not `'name' \| 'age'`                                       | a typo in the sort key is not caught                                                   |
| `json_each(:ids)` with `null`                                                | 2509 until the SQL has `:ids is null`                                 | optional list on SQLite                                                                |

These need new behaviour (a spec decision) and are not changed here.
