# Architecture

## What dbtyper is

dbtyper types SQL in the TypeScript type system. A migration or a query is a string literal; the compiler parses it at the type level, applies migrations to a schema type, checks queries against that schema, and gives the row type of a query. A mistake is a compile error on the SQL argument, with a numeric code and a message. There is no code generation step and no database connection at compile time. It supports PostgreSQL and SQLite.

## Pipeline

1. The lexer (`src/lexer`) turns the text into tokens. [`parser-monad.ts`](src/lexer/parser-monad.ts) holds the state every parser carries: the tokens, the `Syntax` flags, the pending dialect error and the recorded parameter types.
2. Statement parsers (`src/parser`) read one statement each: [`parse-sql-statement.ts`](src/parser/parse-sql-statement.ts) dispatches on the first word, and there is one file per statement or clause (`parse-select-*`, `parse-insert-*`, `parse-create-table-*`, `parse-alter-table-*`, and so on). Statements the parser does not model are skipped up to the next `;`.
3. The expression parser and resolver (`parse-expression-*`, `resolve-expression-*`) turn an expression into an AST and then into a type, with its nullability, against the scope of the `FROM` items.

A migration chain (`sqlMigrations(...).apply(...)`) walks the statements of each migration with `ApplyStatements`, and threads the schema type through them: each statement sees the changes of those before it. A query is parsed against the final schema of the chain. A syntax error is confined to its statement, and the first error is reported.

## Source layout

- `src/lexer`: tokens (`sql-lexer*.ts`), the keyword table, `error-places.ts`, and the parser state ([`parser-monad.ts`](src/lexer/parser-monad.ts)).
- `src/parser`: statement parsers (`parse-*`), the expression resolver (`resolve-*`), the function catalogs (`function-catalog*.ts`, `postgres-functions.ts`, `sqlite-functions.ts` and their extension catalogs), user-declared functions, scopes, and the small type rules (nullability, numeric result types, set operations).
- `src/core`: the schema shape (`jsql-*`), the SQLite view subsystem (`jsql-view-*`, below), the dialect seam (`dialect*.ts`), the public API ([`sql-migrations.ts`](src/core/sql-migrations.ts), [`sql-database.ts`](src/core/sql-database.ts), [`sql-driver.ts`](src/core/sql-driver.ts)), query result types (`sql-query-types.ts`, `sql-type-shape.ts`, `json-*`), parameter probing (`param-probe*.ts`), run-time transactions ([`transaction.ts`](src/core/transaction.ts)), the schema placeholder ([`runtime-schema.ts`](src/core/runtime-schema.ts)) and the run-time text scanner.
- `src/postgres`, `src/sqlite`: the drivers (`dbtyper/postgres`, `dbtyper/sqlite`): run-time adapters plus the type-level driver config (type map and dialect).
- [`src/dbtyper-error.ts`](src/dbtyper-error.ts): the error registry. [`src/index.ts`](src/index.ts): the package entry.
- `packages/dbtyper-nest`: a NestJS adapter. It imports only `@nestjs/common` and holds the database it is given.
- `scripts` (the gate, delivery, generators, the docs check, benchmarks, packaging checks), `examples` (plain PostgreSQL, SQLite with `better-sqlite3` and with `node:sqlite`, NestJS), `docs` (the user guides, linked from [README.md](README.md)), `test`.

A source file holds one concern. A file over about 700 lines or a function over about 100 lines gets a split proposal at review; size never fails lint, CI or a hook. A long concern is split into `name-*.ts` files that the entry file re-exports. The error registry is the one exception.

## Views

A view is evaluated against its tables as they are now (SCHEMA-17). Each view keeps, per column, its lineage: the base columns its expression reads, or an untracked marker where a read is not followed (a CTE, a subquery in `FROM`, a set operation, a function). [`jsql-view-lineage.ts`](src/core/jsql-view-lineage.ts) holds these shapes. When a table changes, the `jsql-view-*` files walk the views that read it ([`jsql-view-walk.ts`](src/core/jsql-view-walk.ts), `-reads`, `-breaks`) and give each a new column set. SQLite expands `*` and derives column names when a view is created, so for SQLite the files `-follow`, `-follow-names`, `-new-names`, `-reexpand` and `-text` follow what it renames or expands again. The state is plain interfaces, so no state holds an earlier state.

## Dialects

The dialect of a chain is a field of its driver's type-level config. It reaches the parser as one flag in the `Syntax` string union, so no parser signature takes a dialect argument.

- Dialect facts are data rows in [`src/core/dialect.ts`](src/core/dialect.ts) (`Dialects`, `DialectOnlyConstructs`, `DialectPhrases`). A new fact is a new row, not a new condition in a parser file. A fact is named for the rule it governs, and no file outside [`dialect.ts`](src/core/dialect.ts) compares against a dialect name.
- A construct of the other engine is its own error: 1900 (PostgreSQL syntax in a SQLite chain) or 1901 (SQLite syntax in a PostgreSQL chain). It is found in the token stream (the lexer tags one-token constructs, the parser state matches keyword phrases) or by the parser of the construct, and it is reported before any plain parser error, because it is the root cause.
- Type-name rules (casts, comparison and arithmetic result types) are written once over a dialect's type-name table.
- A dialect only adds or removes constructs; the same construct has the same meaning in both.

## Function catalogs

What a function returns is data: one row per function in [`postgres-functions.ts`](src/parser/postgres-functions.ts) and [`sqlite-functions.ts`](src/parser/sqlite-functions.ts) (result type, nullability, argument types, arity errors, and its kind: plain, aggregate or window). The row grammar and the one resolver are in [`function-catalog.ts`](src/parser/function-catalog.ts) and [`resolve-function.ts`](src/parser/resolve-function.ts). A dialect fact picks the catalog. User-declared functions (the `functions` map of `sqlMigrations`, and PostgreSQL `CREATE FUNCTION`) join the catalog as rows built from their signatures.

## Run time

- The driver owns `BEGIN`, `COMMIT`, `ROLLBACK` and savepoints, through `createDriver({ transaction(options, fn) })`.
- [`src/core/transaction.ts`](src/core/transaction.ts) holds what is true for every driver: the calls of one `tx` run in call order, a nested transaction holds that queue, a settled `tx` rejects later calls, and a call on the database or an outer `tx` from inside a callback is rejected. Misuse is found through the callback's async context (`AsyncLocalStorage`).
- SQLite is one connection with a turn queue: transactions take the turn one after another.
- `db.withSchema(name)` (PostgreSQL) replaces the placeholder `"$schema"` with the quoted name before the driver gets the text. The one run-time scanner, [`sql-text-scanner.ts`](src/core/sql-text-scanner.ts), skips strings, quoted names, comments and `$$` bodies for it and for the parameter binders.
- The untyped methods (`queryUntyped`, `streamUntyped`) never parse the SQL; their rows are `Record<string, unknown>`.

## Error registry

Every compile error is an entry of [`src/dbtyper-error.ts`](src/dbtyper-error.ts) with a unique id, a unique code in the range of its category, and a unique message. The rest of `src` builds errors from `Errors[...]` and never writes an error literal. A code is never reused: a removed error stays as `OBSOLETE_<code>_<name>`. [`docs/ERROR_CODES.md`](docs/ERROR_CODES.md) is generated from the registry by `npm run gen-error-codes`.

## Tests and the gate

Most tests are type-level (`*.test-d.ts`) and are checked by the compiler. They live in `test/`: `integration` (a statement per file, success and error cases), `dialects`, `functions`, `full` (whole chains), `error-recovery`, `sqlite`, `regression`, `runtime`, `stress`, `bench`, `framework` and `test-utils` (the lexer and the helpers), and `infra` (checks of the repository itself, for example that every active error code is tested and that [`docs/ERROR_CODES.md`](docs/ERROR_CODES.md) is current). A `*.test-d.skip.ts` file holds Checks written before their feature.

`npm run gate` ([`scripts/gate.ts`](scripts/gate.ts)) is the one command that runs what CI runs. The base jobs always run: `build`, `test-ci`, `migrations-tests`, `oldest-ts`, `nest-node22` and `skipped-checks`. `real-postgres`, `quick-starts`, `packed-entry-points` and `editor-budget` are added when the changed paths need them. `npm run test:ci` covers the type checks of sources, tests and examples, the Node test runs, lint, `find-unused` (unused exports; its baseline may only shrink), the packaging check, the docs check (the code blocks of the guides) and the format check. The last line of the output is `gate: ok <jobs>` or `gate: FAIL <job>`. [`docs/TESTING.md`](docs/TESTING.md) lists every job and its trigger.

## Delivery

Work is done on a branch and delivered with [`scripts/deliver.sh`](scripts/deliver.sh): under a lock it merges the branch into the integration branch with `--no-ff`, runs the gate on that merge commit, and pushes exactly that commit only on `gate: ok`. Nothing else pushes the integration branch.
