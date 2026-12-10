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
5fb7e39e vs feat/untyped-migration: docs/MIGRATIONS.md — keep both sides; drop the removed DBTYPER_TEST_MIGRATIONS sentence, keep the untyped-migration text
5fb7e39e vs feat/vscode-highlight: package.json — one script line: test:ci no longer sets DBTYPER_TEST_MIGRATIONS=1; take main-track's line, keep the branch's other changes
60529fe4 vs feat/user-functions: src/core/sql-migrations.ts — the stream() condition `!Array.isArray(rows) || (rows.length === 0 && isStatementWithoutRows(statement))` and its import; keep both sides' lines
7db208dc vs feat/query-corpus-gaps: DECISIONS.md — keep both entries (both add a section at the top)
- b8eea707 vs feat/user-functions: src/parser/function-catalog-result.ts — ResultShape `array-of-arg` branch: keep user-functions' restructured chain and write its result as `SqlArray<FirstArg<C, Args>>` (no `NonNull`, #325 PGT-27).
e89cd791 vs feat/query-corpus-gaps: src/core/jsql-shapes.ts — keep both optional fields (`lineage` and the three `partition*`).
e89cd791 vs feat/query-corpus-gaps: src/core/sql-migrations.ts — keep both flattened field lines (`lineage` and `partitions` / `partition_of` / `partition_key`), joined by `&`.
e89cd791 vs feat/query-corpus-gaps: src/parser/parse-alter-table-alter-column.ts — keep `PartitionGuard`, and wrap its `JsqlDbReplaceColumnNullability<…, "nullable">` in `JsqlDbWidenViews<…, `${Sch}.${Tab}.${Col}`>`.
e89cd791 vs feat/query-corpus-gaps: src/parser/parse-alter-table-rename.ts — keep `PartitionGuard` / `RenamePartitionKeyColumn`, and wrap its `JsqlDbRenameRefs<…>` in `JsqlDbRenameViewLineage<…, `${Sch}.${Tab}.${Old}`, `${Sch}.${Tab}.${New}`>`.
6c61bd37 vs feat/typed-json: src/parser/parse-select-join-using.ts — keep main-track's `NullableScopeEntry` (required `hidden`, new `using`) and add typed-json's `optional: E` line to it.
6266f1d0 (correlated-subqueries + PGT-53/54, #256) vs feat/user-functions: src/parser/parse-select-from-function.ts ParseTableFunctionAlias — keep correlated's column-alias chain (OwnColumnName order, ParseColumnAliases, RenamedColumns, TableFunctionEntry) and read the columns through user-functions' `FunctionCatalogOf<Db>["tables"][L]` (and `OwnColumnName` of `L` if names are lowercased there).
6266f1d0 vs feat/corpus-gaps: test/sqlite/sqlt-69-72-json-each.test-d.ts — take correlated's side (PG json_each is typed by PGT-54); drop corpus-gaps' 2200 expectation for `json_each(c.tags)`.
5d4e537c vs feat/untyped-migration: src/core/sql-database.ts — one-line export type {...} from sql-query-types: keep both lists (add CheckedSql, QueryRow); same vs feat/typed-json
50f445c8 vs feat/user-functions: src/core/sql-database.ts — keep both: RequireValidFunctionMap first, then the SQLT-83 `DataBase = DataBaseAsync & SyncMethodsOf` head; user-functions' own `DataBase<…> = {` line becomes `DataBaseAsync<…> = {` (keep its body changes)
50f445c8 vs feat/typed-json: src/core/sql-migrations.ts database() — `const database = new DataBaseImpl(migrations, this.#defaultSchema, this.#driver, this.jsonTypes)`, then `addSyncMethods(database, this.#driver)`, `return database`
d871fa7f0f3b90eb1e3bd3351fabd866a7124ce2 vs feat/aggregate-nullability, feat/typed-json, feat/query-corpus-gaps, feat/user-functions: src/parser/resolve-function.ts — keep their re-indented Windowed chain, re-add my step `ArgTypeCheck<C, L, ArgsRes, Args> extends infer Typed extends DbtyperErrorShape ? Typed :` before it
d871fa7f0f3b90eb1e3bd3351fabd866a7124ce2 vs feat/correlated-subqueries: src/core/dialect.ts — doc comment only: keep both (fromFunctions text and the argTypes sentence); also docs/ERROR_CODES.md regenerate
69ef2838 vs feat/correlated-subqueries: DECISIONS.md — both add an entry at the top; keep both
fe0988ff vs feat/query-corpus-gaps: src/lexer/parser-monad.ts — SkipToken's new 'mentions' branch: Buffer now takes 3 args (token, rest, M[typeof contextKey]) instead of 5; drop the syntax/counters/dialectError args
