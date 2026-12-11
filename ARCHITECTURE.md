# Architecture

dbtyper parses SQL string literals in the TypeScript type system. This page is the map of the source and of the dialect seam (#51). Requirements live in the spec repo; technical decisions in `DECISIONS.md`.

## Layers

Each file holds one concern (MOD-1); a long concern is split into `name-*.ts` files that the entry file re-exports.

**`src/lexer`**

- `sql-lexer.ts` turns text into tokens and re-exports the token types and `serviceWords`; `sql-lexer-tokens.ts` the token types, `sql-lexer-words.ts` the keyword table, `sql-lexer-chars.ts` characters, operators, spaces, comments and numbers, `sql-lexer-read.ts` the readers of words, parameters and strings.
- `parser-monad.ts` is the state every parser carries (tokens, `Syntax`, dialect error, source spans, the parameter types recorded in one pass).

**`src/parser`: statements**

- `parse-sql-statement.ts` dispatches on the first word and walks a script (`ApplyStatements`); `parse-sql-statement-other.ts` the CREATE / ALTER / DROP and skipped forms; `statement-keywords.ts` the keyword lists; `skip-statement.ts` statements that are skipped to the next `;`.
- SELECT: `parse-select.ts` (entry), `-cte`, `-from`, `-from-function` (set-returning and table-valued functions as FROM items), `-join` (+ `-join-using`: join kinds, USING / NATURAL), `-list` (select items), `-group-by`, `-order-limit`, `-distinct-on`, `-subquery`, `-resolve` (`*` and names), `-names` (output names and keys of items), `-user-types` (user types an item reads), `-set-op` (UNION / INTERSECT / EXCEPT), `-finish` (WHERE, GROUP BY, window, ORDER BY / paging after the list), `-returning` (result accumulator), `-grouped`, `-grouped-valid`, `-grouped-aggregate` (GROUP BY projection rules), `-grouped-rows` (the select list typed again under a GROUP BY: grouped aggregates, CORE-30).
- INSERT: `parse-insert.ts` (entry), `-table`, `-values`, `-select`, `-returning`, `-on-conflict`. UPDATE: `parse-update.ts`, `parse-update-table.ts`. DELETE: `parse-delete.ts`. `parse-set-assignments.ts` is the one `col = expr, …` parser of UPDATE SET and `ON CONFLICT DO UPDATE SET`.
- CREATE TABLE: `parse-create-table.ts`, `-pending` (constraints and spellings waiting for the table end), `-columns`, `-merge`, `-sqlite-end`; column parts `parse-column-constraints.ts` (dispatcher), `-constraint-clauses`, `-generated`, `-default`, `-references`, `-alter-end` (ADD COLUMN); `parse-table-constraints.ts`; `parse-sql-type-words.ts`.
- Other DDL: `parse-alter-table.ts` (+ `-add-drop`, `-add-constraint`, `-rename`, `-alter-column`), `parse-alter-type.ts`, `parse-create-type.ts`, `parse-create-domain.ts`, `parse-create-schema.ts`, `parse-create-view.ts`, `parse-drop.ts` (TABLE, VIEW, TYPE), `parse-drop-schema.ts`, `parse-qualified-name.ts`, `parse-qualified-table-name.ts`, `parse-enum-checks.ts`.

**`src/parser`: expressions**

- `parse-expression.ts` (entry; re-exports) with `parse-expression-ast.ts` (AST and env types), `-bool` (AND/OR/NOT, the `ParseExpressionAST` entry), `-relational` (IS, comparisons, ANY/ALL), `-predicates` (IN, BETWEEN, LIKE, CASE), `-arith`, `-other-op` (`||` and other operators), `-primary` (operands, identifiers), `-paren` (parentheses, nesting depth, operand dispatch), `-cast` (CAST, `::`); `-row` (row values and their comparison); `parse-expression-at-time-zone.ts` (`AT TIME ZONE`, `AT LOCAL`); `parse-function-call.ts` (calls, OVER), `parse-window-spec.ts` (window definitions and frames); `parse-where-expression.ts`.
- `resolve-expression.ts` (AST to type: the per-kind table) with `-compare`, `-case`, `-collections` (array constructor, IN, ANY/ALL, subqueries), `-ident` (identifier chains, parameter lookup), `-params` (parameter probing, NULL propagation); `resolve-column-ref.ts`, `resolve-operators.ts`, `resolve-json-key.ts` (`->` / `->>` with a literal key on typed JSON, JSON-12, JSON-14), `resolve-cast.ts`, `resolve-function.ts`; `resolve-json.ts` (typed JSON: the JSON type of a SQL value, JSON-1, and the JSON-building calls, JSON-3, JSON-4).
- Function catalogs: `function-catalog.ts` is the one row grammar and the `Catalogs` table (rows and hints per catalog kind); `function-catalog-arity.ts` the argument-count rules that are compile errors; `function-catalog-result.ts` the result codes and nullability names of a row; `function-catalog-operators.ts` the `op-…` result codes of operator rows (a dialect's `operatorRows`: `PostgresOperators`, `SqliteOperators`, #281); `postgres-functions.ts` and `sqlite-functions.ts` are data, one row per function.
- Window frames: `window-frame-nullability.ts` (`first_value` / `last_value` over a frame that may be empty are nullable, #320).
- Narrowing (CORE-24…CORE-29): `narrow-not-null.ts` (the columns a WHERE / ON / HAVING proves non-null and the narrowed scope).
- Scope and helpers: `name-suggest.ts` (the one-edit name hints of STMT-19 and of an unknown `schema.table`, #311), `parser-scope.ts`, `scope-unqualified-helpers.ts`, `set-operation-types.ts`, `parser-validate-mutation-value.ts`, `parser-ref-error-third-sentinel.ts`.

**`src/core`**

- Dialect seam: `dialect.ts` (the facts), `dialect-lookup.ts` (the readers of a fact by `Syntax` or database state, and the other-dialect errors; `dialect.ts` re-exports them), `dialect-constructs.ts` (the data of constructs that exist in one engine only, and the phrases that signal them), `dialect-types.ts` (type-name aliases and cast rows) and `dialect-system-tables.ts` (the built-in read-only tables of a dialect: SQLite's `sqlite_schema` and its aliases, #255).
- Schema shape: `jsql-shapes.ts`, `jsql-utils.ts` (database, schema, table and type get/replace; re-exports the others), `jsql-constraints.ts` (constraint names and columns), `jsql-type-refs.ts` (types in use, dropping and renaming referencing constraints), `jsql-columns.ts` (table-level column operations) and `jsql-columns-db.ts` (schema- and database-level), `jsql-sets.ts` (a schema's relations and the pairs they were built from, #227), `jsql-add-column.ts` (ADD COLUMN in one pass), `jsql-rename-type.ts` (ALTER TYPE … RENAME TO), `sql-type-shape.ts`, `comparison-classes.ts`, `json-value.ts` (`JsonValue`), `json-types.ts` (declared JSON column types, `jsonType`, `JsonText`, JSON-9…JSON-11).
- Public API: `sql-database.ts` (`DataBase`, re-exports), `sql-migrations.ts` (`sqlMigrations`, `migration`), `sql-driver.ts` (`createDriver`, driver config), `sql-query-types.ts` (query/stream checks and result types), `sql-select-result-helper.ts`, `stream-requires-rows.ts`, `sql-to-ts-conversion.ts`.
- Run-time text: `sql-text-scanner.ts` is the one run-time scanner that skips strings, quoted names, comments and `$$` bodies; the parameter binders use it.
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

## Typed JSON

A `json` / `jsonb` value's shape is `{ type: "json" | "jsonb"; arg; nullable }`. `arg: null` is `JsonValue` (PGT-11). A structural JSON type (JSON-2) is `arg: { json: T }` (`SqlJson<Base, T, N>`, `sql-type-shape.ts`), where `T` is already the final TS type of the parsed value. It is computed when the expression is resolved (`resolve-json.ts`), because the JSON text that PostgreSQL writes does not depend on the driver's type map (JSON-1). `sql-to-ts-conversion.ts` returns `T` as it is. Everything that copies shapes (subqueries, CTEs, views, set operations, `Nullable`) carries `arg` along. A `::json` / `::jsonb` cast keeps it (`resolve-cast.ts`). `||`, `-` and any function without a JSON row give `arg: null`.

- `SqlJsonType<Db, Shape, Ast>` (not exported yet: export it when another file needs it): the JSON type of any SQL value. The `jsonValues` dialect fact (`dialect-types.ts`) maps SQL type names to `number` / `boolean`, and `else` maps the rest to `string`. Enums, arrays, NULL, string literals (through the AST) and embedded json values are rules in the code.
- JSON-building functions are catalog rows of kind `"json"` with the result code `"<base>/<build>"` (`json/object`, `jsonb/array`, `json/of-array`, …). `CallResult` (`resolve-function.ts`) sends them to `JsonBuildResult`, together with the argument expressions, their shapes and the row's nullability. A new builder is a new `build` name there. The resolver tests the `json` kind together with `window` in one conditional, so other calls cost nothing more (JSON-16). The JSON aggregates (`json_agg`, …, JSON-5) have the kind `json-aggregate`: an aggregate for the predicates of `function-catalog.ts` (grouping, OVER, CORE-30), typed by `JsonBuildResult` (`agg`, `object-agg`); `to_json` / `row_to_json` are kind `json` (`to`).
- Whole rows and `ROW(…)` (JSON-6, JSON-7): `resolve-json-rows.ts` (`JsonRowArg`), entered from `ResolveJsonArgsList` in `resolve-function.ts`, a copy of the argument resolver run only after the plain one failed, for JSON rows. The optional side of an outer join keeps `optional` on its scope entry.
- Combining (JSON-8): `src/core/json-shape-union.ts` (union of shapes), used by CASE, COALESCE and `set-operation-types.ts` (also 3409 for UNION without ALL over json).
- `VARIADIC arr` (the last argument) is marked `variadic: true` on its expression (`parse-function-call.ts`).
- Declared column types (JSON-9…JSON-11): `src/core/json-types.ts`. `sqlMigrations({ jsonTypes })` normalizes the map into the chain's `json_types` (one `JsonDecl` per key; absent without `jsonTypes`). After every DDL statement `AsDdlResult` (`parse-sql-statement-other.ts`) runs `DeclareJsonColumns`, which gives each declared column that is json/jsonb now (SQLite: TEXT marked `arg: "json"` by `parse-create-table-columns.ts`) `arg: { json: T; declared: true }`; from there `T` flows like any structural type. `.database()` takes the `this` type `JsonTypesThis`: a key that names no JSON column of the final schema is error 2408 there. Writes: `JsonAssignmentCheck`, called after the assignment check passed in `parser-validate-mutation-value.ts` (VALUES, SET) and `parse-insert-select.ts`. `jsonType`, `parseJsonText`, `JsonText` live there too (RUN-20).
- `->` / `->>` with a literal key (JSON-12, JSON-14): `src/parser/resolve-json-lookup.ts` is dialect-neutral (`JsonKeyType<T, Key, Where>`: the property or element type with `null` where it may be absent, or 2309; `JsonLiteralKey`, `JsonOperandName`); `src/parser/resolve-json-key.ts` wraps the result: `PgJsonKey` for a json/jsonb operand (falls back to PGT-24), `JsonTextKey` for JSON text (SQLite: `->` JSON text again, `->>` the SQL value; falls back to the `operatorRows` row, SQLT-36). A declared column's `arg` also carries `column: "users.settings"` (the key as written), which a result of `->` keeps for 2309.
- SQLite JSON text (JSON-13, JSON-14): a TEXT shape with `arg: { json: S }`. The SQLite catalog rows of the JSON calls have kind `json` / `json-aggregate` and base `text` (`text/object`, `text/array`, `text/agg`, `text/object-agg`; `text/parse` for `json(x)`, which keeps its argument's type; `text/edit` for `json_set` and the like, no type); `JsonBuildResult` sends base `text` to `JsonTextBuildResult` (BLOB → 2516). Inside JSON, JSON text is embedded only when the argument expression is directly such a call or a `->` (`EmbedsJsonText`, resolve-json.ts), else it is a string. `sql-to-ts-conversion.ts` turns it into `JsonText<S>` only when the type map has `json_text: true` (the SQLite row map; the parameter map has not, so parameters stay `string`). Only base `json…` rows may take whole rows (`JsonCallRow`, resolve-function.ts).

## Tests

`test/integration` holds `*.success.test-d.ts` / `*.error.test-d.ts` type tests and runtime tests; `test/dialects` the SQLite and PostgreSQL cases tagged with spec IDs; `test/infra` checks of the repository itself (every error code is tested, file naming); `test/runtime`, `test/sqlite`, `test/stress`, `test/full`, `test/framework`, `test/error-recovery` the rest.

The gate (`npm run test:ci`): `typecheck:full`, the example typechecks and tests, `node --test`, `lint`, `find-unused` (an export used nowhere fails; the baseline may only shrink) and `format:check` (prettier).
