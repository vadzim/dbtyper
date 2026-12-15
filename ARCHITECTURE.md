# Architecture

dbtyper parses SQL string literals in the TypeScript type system. This page is the map of the source and of the dialect seam (#51). Requirements live in the spec repo; technical decisions in `DECISIONS.md`.

## Layers

Each file holds one concern (MOD-1); a long concern is split into `name-*.ts` files that the entry file re-exports.

**`src/lexer`**

- `sql-lexer.ts` turns text into tokens and re-exports the token types and `serviceWords`; `sql-lexer-tokens.ts` the token types, `sql-lexer-words.ts` the keyword table, `sql-lexer-chars.ts` characters, operators, spaces, comments and numbers, `sql-lexer-read.ts` the readers of words, parameters and strings.
- `parser-monad.ts` is the state every parser carries (tokens, `Syntax`, dialect error, source spans, the parameter types recorded in one pass).

**`src/parser`: statements**

- `parse-sql-statement.ts` dispatches on the first word and walks a script (`ApplyStatements`); `parse-sql-statement-other.ts` the CREATE / ALTER / DROP and skipped forms; `statement-keywords.ts` the keyword lists; `skip-statement.ts` statements that are skipped to the next `;`; `effect-statement.ts` the statement guard of an untyped step's effect (flag `effect-only`, SCHEMA-35).
- SELECT: `parse-select.ts` (entry), `-cte`, `-from`, `-from-function` (set-returning and table-valued functions as FROM items), `-join` (+ `-join-using`: join kinds, USING / NATURAL), `-list` (select items), `-group-by`, `-order-limit`, `-distinct-on`, `-subquery`, `-resolve` (`*` and names), `-names` (output names and keys of items), `-user-types` (user types an item reads), `-set-op` (UNION / INTERSECT / EXCEPT), `-finish` (WHERE, GROUP BY, window, ORDER BY / paging after the list), `-returning` (result accumulator), `-grouped`, `-grouped-valid`, `-grouped-aggregate` (GROUP BY projection rules).
- INSERT: `parse-insert.ts` (entry), `-table`, `-values`, `-select`, `-returning`, `-on-conflict`. UPDATE: `parse-update.ts`, `parse-update-table.ts`. DELETE: `parse-delete.ts`. `parse-set-assignments.ts` is the one `col = expr, …` parser of UPDATE SET and `ON CONFLICT DO UPDATE SET`.
- CREATE TABLE: `parse-create-table.ts`, `-pending` (constraints and spellings waiting for the table end), `-columns`, `-merge`, `-sqlite-end`; column parts `parse-column-constraints.ts` (dispatcher), `-constraint-clauses`, `-generated`, `-default`, `-references`, `-alter-end` (ADD COLUMN); `parse-table-constraints.ts`; `parse-sql-type-words.ts`.
- Other DDL: `parse-alter-table.ts` (+ `-add-drop`, `-add-constraint`, `-rename`, `-alter-column`), `parse-alter-type.ts`, `parse-create-type.ts`, `parse-create-domain.ts`, `parse-create-schema.ts`, `parse-create-view.ts`, `parse-drop.ts` (TABLE, VIEW, TYPE), `parse-drop-schema.ts`, `parse-qualified-name.ts`, `parse-qualified-table-name.ts`, `parse-enum-checks.ts`.

**`src/parser`: expressions**

- `parse-expression.ts` (entry; re-exports) with `parse-expression-ast.ts` (AST and env types), `-bool` (AND/OR/NOT, the `ParseExpressionAST` entry), `-relational` (IS, comparisons, ANY/ALL), `-predicates` (IN, BETWEEN, LIKE, CASE), `-arith`, `-other-op` (`||` and other operators), `-primary` (operands, identifiers), `-paren` (parentheses, nesting depth, operand dispatch), `-cast` (CAST, `::`); `-row` (row values and their comparison); `parse-expression-at-time-zone.ts` (`AT TIME ZONE`, `AT LOCAL`); `parse-function-call.ts` (calls, OVER), `parse-window-spec.ts` (window definitions and frames); `parse-where-expression.ts`.
- `resolve-expression.ts` (AST to type: the per-kind table) with `-compare`, `-case`, `-collections` (array constructor, IN, ANY/ALL, subqueries), `-ident` (identifier chains, parameter lookup), `-params` (parameter probing, NULL propagation); `resolve-column-ref.ts`, `resolve-operators.ts`, `resolve-cast.ts`, `resolve-function.ts`.
- Function catalogs: `function-catalog.ts` is the one row grammar and the `Catalogs` table (rows and hints per catalog kind); `function-catalog-arity.ts` the argument-count rules that are compile errors; `function-catalog-result.ts` the result codes and nullability names of a row; `function-catalog-operators.ts` the `op-…` result codes of operator rows (a dialect's `operatorRows`: `PostgresOperators`, `SqliteOperators`, #281); `postgres-functions.ts` and `sqlite-functions.ts` are data, one row per function.
- Window frames: `window-frame-nullability.ts` (`first_value` / `last_value` over a frame that may be empty are nullable, #320).
- Narrowing (CORE-24…CORE-29): `narrow-not-null.ts` (the columns a WHERE / ON / HAVING proves non-null and the narrowed scope).
- Scope and helpers: `name-suggest.ts` (the one-edit name hints of STMT-19 and of an unknown `schema.table`, #311), `parser-scope.ts`, `scope-unqualified-helpers.ts`, `set-operation-types.ts`, `parser-validate-mutation-value.ts`, `parser-ref-error-third-sentinel.ts`.

**`src/core`**

- Dialect seam: `dialect.ts` (the facts), `dialect-lookup.ts` (the readers of a fact by `Syntax` or database state, and the other-dialect errors; `dialect.ts` re-exports them), `dialect-constructs.ts` (the data of constructs that exist in one engine only, and the phrases that signal them), `dialect-types.ts` (type-name aliases and cast rows) and `dialect-system-tables.ts` (the built-in read-only tables of a dialect: SQLite's `sqlite_schema` and its aliases, #255).
- Schema shape: `jsql-shapes.ts`, `jsql-utils.ts` (database, schema, table and type get/replace; re-exports the others), `jsql-constraints.ts` (constraint names and columns), `jsql-type-refs.ts` (types in use, dropping and renaming referencing constraints), `jsql-columns.ts` (table-level column operations) and `jsql-columns-db.ts` (schema- and database-level), `jsql-sets.ts` (a schema's relations and the pairs they were built from, #227), `jsql-add-column.ts` (ADD COLUMN in one pass), `jsql-rename-type.ts` (ALTER TYPE … RENAME TO), `sql-type-shape.ts`, `comparison-classes.ts`.
- Public API: `sql-database.ts` (`DataBase`, re-exports), `sql-migrations.ts` (`sqlMigrations`, `migration`, the chain steps `apply`, `applyUntyped`, `declare`), `sql-migrations-effect.ts` (the `effect` check and schema of `applyUntyped` / `declare`), `sql-driver.ts` (`createDriver`, driver config), `sql-query-types.ts` (query/stream checks and result types), `sql-select-result-helper.ts`, `stream-requires-rows.ts`, `sql-to-ts-conversion.ts`, `transaction.ts` (run-time transactions: queue, misuse checks, end of `tx`; RUN-26…RUN-40), `transaction-options.ts` (the `options` per dialect).
- Run-time text: `sql-text-scanner.ts` is the one run-time scanner that skips strings, quoted names, comments and `$$` bodies; the parameter binders and the schema placeholder use it. `runtime-schema.ts` is `db.withSchema(name)` (PostgreSQL only): it replaces the placeholder `"$schema"` with the quoted name before the driver gets the text; whether a dialect has a placeholder is a fact of its lexical rules, so SQLite never scans for it.
- `param-probe.ts` (parameter types: the probes and the retry loop) with `param-probe-once.ts` (one pass: a parameter the text names once is typed where it stands, #234), `type-utils.ts` with `numbers-table.ts` (0..199 written out, behind `Inc` / `Dec`, #267).
- Sync API: `sql-database-sync.ts` (`querySync` / `streamSync` of a database whose driver is synchronous, its type and run-time part, SQLT-83).

**Elsewhere**

- `src/postgres`, `src/sqlite`: drivers (`dbtyper/postgres`, `dbtyper/sqlite`): run-time adapters plus the type-level driver config (type map, dialect). `bind-colon-named-params-for-pg.ts` binds `:name`.
- `src/dbtyper-error.ts`: every error code with its message; codes are never reused (unused ones become `OBSOLETE_*`).
- `src/index.ts`: the package entry.
- `scripts`: `find-unused-exports.ts` (with `unused-exports-baseline.json`, which may only shrink), `gen-error-codes.ts` (writes `docs/ERROR_CODES.md` from the registry; `npm run gen-error-codes`), `gen-param-stress.ts`, `bench-editor.ts` and `bench-per-query.ts` (`npm run bench:editor`, `npm run bench:query`: editor latency and the per-query type cost, #219, #231), `create-pr.sh`.

A migration is parsed by `ApplyStatements`, which walks statements with `ParseSqlStatement` and threads the schema type; a query is parsed against the final schema.

## The dialect seam

A chain speaks one dialect, taken from its driver config (`DriverConfig["dialect"]`, `"postgres"` or `"sqlite"`). It reaches the parser as one flag in the lexer's `Syntax` string union (`dialect:postgres` / `dialect:sqlite`), so no parser signature carries a dialect argument.

Rules (the header of `src/core/dialect.ts` is the authority):

- Dialect facts are rows of data (`Dialects`, `DialectOnlyConstructs`, `DialectPhrases`), not conditions spread over parser files. A new fact is a new column or row.
- A construct of the other engine is detected in the token stream and reported with its own code (1900 PostgreSQL-only, 1901 SQLite-only); the first such error is carried by the end-of-text token and reported before any parser error, since it is the root cause.
- Dialect files only add or remove; the same construct never gets a different meaning per dialect.
- The cast rules read `DialectCastRow` rows (`dialect-types.ts`); no known exceptions are listed today.

## Function catalogs

Function result types and nullability are rows in `postgres-functions.ts` and `sqlite-functions.ts`, read through the one grammar and `Catalogs` table of `function-catalog.ts` (FCAT-2); `resolve-function.ts` is the resolver. A dialect's `functionCatalog` fact (`typed` or `affinity`) picks the catalog.

Declared functions (FN-36…FN-53) join the catalog: `src/core/sql-functions.ts` is the public `functions` map of `sqlMigrations` and the one internal signature shape; `declared-functions.ts` turns the chain's signatures into catalog rows (`FunctionCatalogOf<Db>`, read everywhere the catalog is) and picks overloads; on PostgreSQL `parse-create-function.ts`, `parse-function-params.ts` and `parse-drop-function.ts` read `CREATE`/`DROP`/`ALTER FUNCTION` and `function-declarations.ts` keeps the declared overloads in the chain state.

## Run time

- **Rows.** A typed query returns the row type the parser computed. An untyped query (`queryUntyped`, the untyped steps of a migration chain, its `database()`) returns `Record<string, unknown>` rows, never `any`: the caller narrows them.
- **Transactions.** `db.transaction(fn)` / `db.transaction(options, fn)` and `tx.transaction(fn)` (a savepoint). The driver owns BEGIN, COMMIT, ROLLBACK and savepoints through `createDriver({ transaction(options, fn) })`; the options pass through unchanged (`undefined` when there are none), and what they may hold is the dialect fact `transactionOptions` (PostgreSQL isolation and read-only, SQLite `mode`). `src/core/transaction.ts` holds what is true for every driver: one `tx` runs its calls in call order, a nested transaction holds that queue, a settled `tx` rejects every later call, and a call on the database or an outer `tx` from inside a callback rejects. That misuse is found through the callback's async context (`AsyncLocalStorage`), so it needs no extra argument.
- **SQLite has one connection.** Transactions on one handle take turns in a queue (BEGIN DEFERRED / IMMEDIATE / EXCLUSIVE). A synchronous call cannot wait, so a sync call while a transaction is open throws instead of interleaving with it.

## Code rules

These hold in every TypeScript file and the lint enforces them; a rule is never switched off by a comment (inline lint config is off), only by a file-level override in `eslint.config.js` that states its reason.

- **Node.** The shipped package runs on Node ≥ 22.13 and is built for ES2024 (`tsconfig.build.json`); CI runs Node 22 and the current Node. Development and examples use the current Node and the full standard library types (`lib: esnext`). A feature Node 22 lacks comes from a targeted core-js polyfill, never a hand-written helper.
- **Modern Node APIs only.** Files through `node:fs/promises`; the web globals (`fetch`, `URL`, `crypto`, `TextEncoder`, `structuredClone`); ESM only, with `import.meta.dirname` / `filename` / `main`. CommonJS forms, callback and sync file APIs are banned.
- **No `any`.** Type-aware `no-explicit-any` and `no-unsafe-*` are errors. External data (files, network, driver output, JSON) is parsed with Zod 4 at the boundary, so the code behind it has real types. `eval`, implied eval and `new Function` are banned in our code.
- **Lint memory.** Type-only test files (`*.test-d.ts`, `test/stress`) are linted without type information: their types are the very expensive parser instantiations, and type-aware lint of them would cost the memory of a full typecheck for no rule that needs it. `typecheck` checks them.

## Tests

`test/integration` holds `*.success.test-d.ts` / `*.error.test-d.ts` type tests and runtime tests; `test/dialects` the SQLite and PostgreSQL cases tagged with spec IDs; `test/infra` checks of the repository itself (every error code is tested, file naming); `test/runtime`, `test/sqlite`, `test/stress`, `test/full`, `test/framework`, `test/error-recovery` the rest.

The gate (`npm run test:ci`): `typecheck:full`, the example typechecks and tests, `node --test`, `lint`, `find-unused` (an export used nowhere fails; the baseline may only shrink) and `format:check` (prettier).
