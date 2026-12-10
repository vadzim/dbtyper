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
