# Changelog

All notable changes to `dbtyper`, from the last npm release (0.0.4) on. The package version is not bumped yet.

## Unreleased

Source: the rc-a review reports (Updates 3 to 11) and the README and docs work after them. Error codes are in [docs/ERROR_CODES.md](./docs/ERROR_CODES.md); the registry has 350+ active codes.

### Breaking

- `GetQueryError` and `GetStreamError` accept only a database type as `D`, and `GetApplyError` only a `sqlMigrations(...)` type (RUN-61): a wrong `D` is a compile error where written, not a `never` result. `GetStreamError` and `GetApplyError` are exported from `dbtyper`.

- PostgreSQL: the `public` schema exists from the start; `create schema public;` is error 3200 (`if not exists` is a no-op).
- An unknown leading word of a statement (`selec`, `udpate`) is error 1930, or 1931 with a "did you mean" hint, instead of being skipped. Use `queryUntyped` / `streamUntyped` for SQL the parser does not know.
- DDL and `truncate` passed to `query` have type `unknown`.
- The PostgreSQL driver no longer rewrites `?` to `$n`: use `$n` or `:name`. `?` is no parameter on PostgreSQL.
- `query`, `stream` and `.apply` reject a plain `string` SQL (error 2120); `query` / `stream` got an extra type parameter.
- `SqlDriver<SqliteDriver>` no longer accepts the real SQLite drivers: use `SqliteSqlDriver<_, SingleStatement = true>`.
- `nodeSqliteDriver` no longer runs only the first statement; more than one statement in a `query` or `stream` on `node:sqlite` is a compile error. Parameters the SQL does not use are rejected at compile time.
- Stricter checks that turn accepted SQL into errors: `INSERT ... SELECT` checks NOT NULL columns (3300) and needs `AS` aliases (3402); `ON CONFLICT ON CONSTRAINT` matches names exactly; `ALTER COLUMN` on a missing column; foreign keys checked on `DROP COLUMN` / `DROP TABLE` (3213, 3214); `DROP TYPE` of a type in use; `DROP TABLE` of a view (3502); many typos after `CREATE` / `DROP` / `ALTER` (1105, 1933-1936).
- Typing changes: `int8`, `numeric` and `count(*)` are `string` (as the pg driver returns them); every result column that can be NULL carries `| null`; `x IN (subquery)` and `= ANY(array)` are non-null; SQLite NUMERIC affinity reads `number | string`.
- Limits: expression nesting 8 (5020, 5021) and `$200` / `?250` (2407) are errors instead of raw TS2589.

### Added

- **SQLite**: type affinity, rowid and keys, `json_each` / `json_tree`, `INDEXED BY`, `ON CONFLICT` checks, function catalog, errors for PostgreSQL-only syntax (1900, 1901); `better-sqlite3` and `node:sqlite` drivers under `dbtyper/sqlite`; on them the database also has `querySync` / `streamSync` (typed, without promises; a `createDriver` driver gets them with `synchronous: true` and `querySync`).
- **PostgreSQL**: arrays, enums, domains, `COLLATE`, `AT TIME ZONE`, named function arguments, `ALTER TYPE ... RENAME`, row comparisons, `ARRAY(subquery)`, data-modifying CTEs, the built-in function catalog, `CREATE VIEW` column lists, `DROP ... CASCADE | RESTRICT`.
- Both: named windows (`WINDOW`, `OVER w`), narrowing by `IS NOT NULL` and `column = column`, `WITH` before `INSERT` / `UPDATE` / `DELETE`, `VALUES` as a CTE body, `INSERT ... SELECT` with `RETURNING` and `ON CONFLICT`, `IS :p` with a null parameter, dynamic-query idioms ([docs/DYNAMIC-QUERIES.md](./docs/DYNAMIC-QUERIES.md)), 150 parameters per statement, tables of 300+ columns, long migration chains (a real 189-migration schema type-checks as one chain).
- **Transactions**: `db.transaction(fn)` / `db.transaction(options, fn)` commit when `fn` resolves and roll back when it throws; `tx.transaction(fn)` is a savepoint; `Transaction<typeof db>` and `Queryable<typeof db>` types; options `isolation` / `readOnly` (PostgreSQL) and `mode` (SQLite); a `createDriver` driver may give `transaction(options, fn)`.
- 13 query fixes from 929 real queries of six public projects, and Prisma quoted enums.
- Docs: README install section and comparison with other tools, CI recipe, [Supported SQL](./docs/SUPPORTED-SQL.md).
- **Schema cache**: `dbtyper cache` (best as `"prepare": "dbtyper cache"` in `package.json`) writes a type-level cache to `node_modules/dbtyper/cache/index.d.ts`; the hover after an edit on a 200-migration chain costs about 14% of the instantiations it costs without it. A dbtyper error on an `.apply(…)` argument is now TS2769 ("No overload matches this call"), with the same dbtyper text in its last part.

### Changed

- Cost per query fell from about 19.4k to about 8.7k type instantiations; completion inside a query string costs 360 instantiations (was 13M); the editor budget (hover after an edit at most 2 s on TypeScript 7, 5 s on TypeScript 6) is a CI job.
- Toolchain: built and tested with TypeScript 7.0.2, with a CI job on 6.0.2; supported for users: TypeScript 6.0.2 or newer, Node 22.13 or newer.
- README: `.apply()` only types the migration, it does not run the SQL (the SQLite snippet now runs).

### Fixed

- PostgreSQL `greatest`, `least`, `coalesce` and `nullif` over arguments of different comparison classes (`greatest(int_col, text_col)`, `coalesce(text_col, uuid_col)`) are error 2500, as PostgreSQL rejects them; they compiled (#413).
- SQLite big-integer mode: a choice between an integer and a real value (`coalesce(real_col, 0)`, `ifnull`, `iif`, two-argument `max`/`min`, `CASE`, `UNION`/`INTERSECT`/`EXCEPT`) is `number | bigint`, as the row holds `0n` when the integer is chosen; it was `number` (#405).
- `declaration: true`: `export const db = ...` no longer fails with TS2883; the package exports the types an inferred db type names (#312).
- PostgreSQL `array_length` is `number | null` (NULL for an empty array); `array_upper`, `array_lower`, `array_ndims`, `array_dims` are typed and nullable (#308).
- SQLite upsert: `on conflict (k) do update set v = v + 1` (an unqualified column is the existing row) is no longer error 3404; PostgreSQL keeps 3404 (#309).
- An aggregate in `WHERE` or `JOIN ON` is error 3420 (was accepted); `substr` / `substring` with other than 2 or 3 arguments is error 3647 (#310).
- `shop.ordrs` with an existing schema `shop` is error 2200 `Unknown table shop.ordrs` (was 2207 `Unknown schema or table shop`), or 2222 with a `did you mean shop.orders?` hint (#311).
- Did you mean: an unknown column with a column of the tables in scope one edit away is error 2302 `Unknown column nmae in SELECT list; did you mean name?` (was 2300); an unknown table one edit away from a table of the default schema is 2222 (was 2200); a misspelled clause keyword after a SELECT (`from users WHER id = 1`) is 1007 naming the word with `did you mean WHERE?` (was 1105 `Expected semicolon after SELECT`) (#363, ERR-23, ERR-24).
- Did you mean, everywhere a statement can stop: a misspelled clause keyword in DELETE, UPDATE and INSERT … SELECT, inside a subquery or CTE body, after UNION (`selct`), FOR (`updat`) and NULLS (`frst`) is 1007 with `did you mean …?` (was 1105, 1305, 1309, 4901, 3412, 1126 or 1127); `GetQueryError` returns the same code. Of several tables one edit away, 2222 suggests the first declared. 4901 and 3412 point at the token where the parse stopped (were at the first word). A trailing word near no keyword stays 1105.

### Known limits

- One very long `SELECT` can still hit TS2589 (#105); parameters in a `VALUES` CTE cannot be inferred (2405); FTS5 is not supported.
