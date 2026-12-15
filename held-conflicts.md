# Held branches: pairwise merge conflicts (2026-12-02, after the held refresh)

Each held branch merges cleanly into track A on its own. These pairs conflict with each other (git merge-tree; docs/ERROR_CODES.md is generated and left out). Merge in approval order, and resolve each conflict against the branch already merged.

- lim3-check, converter-proto, vscode-highlight: `.prettierignore` (each pair).
- untyped-migration vs correlated-subqueries, query-corpus-gaps, aggregate-nullability, typed-json: ARCHITECTURE.md; vs typed-json also sql-migrations.ts.
- correlated-subqueries vs corpus-gaps: dbtyper-error.ts, parse-select-finish.ts, parse-select-from.ts, parse-select-join.ts. Vs user-functions: parse-select-from.ts. Vs query-corpus-gaps: ARCHITECTURE.md, dbtyper-error.ts, parse-select-finish.ts, parse-select-grouped.ts, parse-select.ts. Vs typed-json and aggregate-nullability: ARCHITECTURE.md, parse-select-finish.ts. Vs converter-proto: DECISIONS.md.
- corpus-gaps vs query-corpus-gaps: dbtyper-error.ts, parse-select-finish.ts. Vs user-functions: dialect.ts, sql-migrations.ts. Vs typed-json and aggregate-nullability: DECISIONS.md, parse-select-finish.ts.
- query-corpus-gaps vs typed-json: ARCHITECTURE.md, parse-alter-table-rename.ts, parse-expression-ast.ts, parse-function-call.ts, parse-insert-select.ts, parse-select-cte.ts, postgres-functions.ts, resolve-expression.ts, resolve-function.ts, sqlite-functions.ts. Vs aggregate-nullability: ARCHITECTURE.md, parse-expression-ast.ts, parse-function-call.ts, postgres-functions.ts, resolve-expression.ts. Vs user-functions: resolve-function.ts.
- aggregate-nullability vs user-functions: function-catalog-result.ts, resolve-function.ts.
- typed-json vs user-functions: ARCHITECTURE.md, scripts/test-real-postgres.ts, dialect.ts, sql-migrations.ts, index.ts, function-catalog-result.ts, function-catalog.ts, resolve-function.ts.

Stacked: typed-json sits on aggregate-nullability (merge #39 before #41).
Error codes: no duplicates inside or between branches (reserved-codes.txt).
6266f1d0 (correlated-subqueries + PGT-53/54, #256) vs feat/user-functions: src/parser/parse-select-from-function.ts ParseTableFunctionAlias — keep correlated's column-alias chain (OwnColumnName order, ParseColumnAliases, RenamedColumns, TableFunctionEntry) and read the columns through user-functions' `FunctionCatalogOf<Db>["tables"][L]` (and `OwnColumnName` of `L` if names are lowercased there).
6266f1d0 vs feat/corpus-gaps: test/sqlite/sqlt-69-72-json-each.test-d.ts — take correlated's side (PG json_each is typed by PGT-54); drop corpus-gaps' 2200 expectation for `json_each(c.tags)`.
d871fa7f0f3b90eb1e3bd3351fabd866a7124ce2 vs feat/aggregate-nullability, feat/typed-json, feat/query-corpus-gaps, feat/user-functions: src/parser/resolve-function.ts — keep their re-indented Windowed chain, re-add my step `ArgTypeCheck<C, L, ArgsRes, Args> extends infer Typed extends DbtyperErrorShape ? Typed :` before it
d871fa7f0f3b90eb1e3bd3351fabd866a7124ce2 vs feat/correlated-subqueries: src/core/dialect.ts — doc comment only: keep both (fromFunctions text and the argTypes sentence); also docs/ERROR_CODES.md regenerate


(2026-12-11: main-track-vs-branch lines removed: resolved by the #342 refresh; the pair list above was not re-checked after it.)

## 2026-12-15 refresh onto main-track 1fcf0ed9 (#344-#348 rules)

- not-null-narrowing: DECISIONS.md top entry (main-track's #348 first, then CORE-32; newest first).
- untyped-migration: examples/typed-postgres/test/integration.test.ts header: keep the branch's `Equal` / `assertType` helpers, take main-track's `path.resolve(import.meta.dirname, "..")`. Lint-era fixes: scripts/gen-untyped-stress.mjs (node:fs/promises writeFile, import.meta.dirname; same output), schema-33-38 test-d `readFile` from node:fs/promises.
- user-functions: merged clean. Lint-era fixes: fn-36-46 runtime test `import BetterSqlite3 from "better-sqlite3"` (no createRequire) and a `const value: unknown = Reflect.get(...)` in the RUN-50 Proxy (no-unsafe-return); fn-36-47 reads `testEnv.DBTYPER_PG_URL` (test-env.ts, Zod) instead of process.env.
- aggregate-nullability: merged clean. Lint-era fix: core-30-grouped-aggregates-sqlite.test.ts static better-sqlite3 import.
- typed-json: merged clean with main-track, then the refreshed aggregate-nullability merged in (no conflict). Lint-era fix: json-15-sqlite-json-text.test.ts static better-sqlite3 import.
- Pattern for later branches: every `createRequire(import.meta.url)` + `require("better-sqlite3") as new (...)` becomes `import BetterSqlite3 from "better-sqlite3"`; every `process.env.DBTYPER_PG_URL` in a test becomes `testEnv.DBTYPER_PG_URL`.
- typed-json NOT pushed: merged result (local 8df9d05b in wt/rf-typed-json) passes everything except `npm run lint`, which dies with a JS heap OOM at Node's default ~4.1 GB limit; with `--max-old-space-size=8192` it passes, 0 errors, peak RSS 6.1 GB, vs main-track's own lint at ~4.1 GB peak RSS (already near the limit). Needs a lead decision: raise the lint heap, split the type-aware lint, or cut the cost of the typed-json types.
