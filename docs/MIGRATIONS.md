## Migrations

Use **`migration(\`…\`)`** for SQL that is a **real migration**: versioned DDL/DML you expect every environment to run in order (including production), and that you typically **export** as `.sql`for your migration runner.`migration(sql)`returns its SQL string unchanged and keeps its literal type, so the SQL is still type-checked when it goes through`apply`.

- Chain those modules with **`sqlMigrations({ driver }).apply(sql)`** (for example `.apply((await import("./001.do.schemas.js")).generateSql())`) so the type-level catalog matches the database.

- **Runtime selection:** Export/apply is driven by the migration modules you include in your migration runner (for examples: all `*.do.*.js` files in the migrations folder).

### Shape

A migration module exports a `generateSql()` function that returns its SQL through `migration(...)`; consumers (like migration runners) select and execute the `*.do.*` modules in order. Complete examples: `examples/typed-postgres/migrations/` and `examples/typed-sqlite-node/migrations/`.

### Testing

When the environment variable `DBTYPER_TEST_MIGRATIONS` is set, `migration()` throws if it is called from a file that is not JavaScript. This repository's tests set it to check that dbtyper works with plain JavaScript migration modules; leave it unset in your application.

### Untyped migration steps

A migration dbtyper cannot parse yet (a partitioned table, an FTS5 virtual table, a PL/pgSQL `DO` block, a trigger) does not block the chain. Put it in an untyped step and state its schema effect as DDL dbtyper does parse:

```ts
sqlMigrations({ driver })
	.apply(m001.generateSql())
	.applyUntyped(m002.generateSql(), { effect: m002.effect(), name: "002" })
	.apply(m003.generateSql())
	.database()
```

- **`applyUntyped(sql, { effect?, name? })`**: `sql` (any `string`, also one read from a `.sql` file) is never parsed. It is listed in `database.migrations` as `{ source: sql, path: name }` (`name` defaults to `""`), unchanged, so your runner runs it as written. The schema after the step is the schema before it changed by `effect`; without `effect` it is unchanged (a trigger, a function, a data fix).
- **`effect`**: DDL in the chain's dialect (`create table`, `alter table`, `create type`, …), checked with the same rules and errors as the same text in `apply`, and never sent to the database. It must be a string literal or `migration(...)` (6001); it may not hold SELECT, WITH, INSERT, UPDATE or DELETE (6000) and must hold at least one statement (6002). An error is reported on the `effect` property.
- **`declare(effect)`**: a types-only step: the effect changes the schema, nothing is recorded or run. Use it to adopt dbtyper in a project with a long history: `sqlMigrations({ driver }).declare(currentSchemaDdl).apply(m301)…`, where `currentSchemaDdl` is the live schema as DDL (a trimmed `pg_dump --schema-only` or SQLite `.schema`). If fresh databases must still be created from the dump, use `.applyUntyped(dumpSql, { effect: currentSchemaDdl })` instead. `declare` may stand anywhere, e.g. for tables an extension creates.
- **dbtyper trusts the effect.** It never compares it with `sql` or with the database: an effect that misstates the SQL gives types that do not match the database. Keep the effect next to its SQL: an untyped migration module exports `generateSql()` and `effect()`, both through `migration(...)`:

```js
// migrations/003.do.post_search.js
import { migration } from "dbtyper"

export const generateSql = () => migration(`create virtual table post_search using fts5(title, body);`)
export const effect = () => migration(`create table post_search (title text, body text);`)
```

Complete examples: `examples/typed-sqlite-node/migrations/003.do.post_search.js` (FTS5) and `examples/typed-postgres/migrations/005.do.events.js` (a partitioned table).
