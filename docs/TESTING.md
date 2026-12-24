# Testing and the gate

## `npm run test:fast`

The fast tier, run on every change (about 50 s: 22 s type check of `src`, 27 s of runtime unit tests; real-PostgreSQL tests skip without `DBTYPER_PG_URL`). `npm run test:fast -- test/x.test-d.ts` also type-checks just those files with the test config's options; a named `*.skip.ts` file is checked as the gate's skipped-checks job does (its errors are expected, #460). Logs go to `.logs/fast/`; the last line is `fast: ok <steps>` or `fast: FAIL <step>`. Feature delivery (`scripts/deliver.sh`) is `test:fast` plus the touched tests (`DELIVER_TESTS="test/a.test-d.ts"`); the full gate below runs only in the integration-branch test loop.

## `npm run gate`

One command runs what CI runs, so a change is not delivered green locally and red in CI. It always runs the base jobs and adds the others from the files the change touches (`git diff --name-only origin/sqlite-pg/main-track...HEAD`, the uncommitted changes, and, when HEAD is a merge commit, what the merge brought in).

| Job                   | Runs                                                                                                                                                                 | When                                                                                                                 |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `build`               | `npm run build`                                                                                                                                                      | always                                                                                                               |
| `test-ci`             | `npm run test:ci` (type checks, examples, runtime tests, lint, unused exports, docs)                                                                                 | always                                                                                                               |
| `migrations-tests`    | `DBTYPER_TEST_MIGRATIONS=1 node --test "test/**/*.test.ts"`                                                                                                          | always                                                                                                               |
| `ts6-guard`           | `npm run test:ts6-guard` (TEST-12: `typescript@6.0` fails a consumer query with "dbtyper needs TypeScript 7.0 or newer", not TS2589)                                 | always                                                                                                               |
| `nest-node22`         | the `dbtyper-nest` tests on Node 22                                                                                                                                  | always                                                                                                               |
| `skipped-checks`      | type-checks `test/**/*.test-d.skip.ts`; their errors are expected and only counted                                                                                   | always                                                                                                               |
| `real-postgres`       | a `pgvector/pgvector:pg16` container (removed afterwards), `npm run test:postgres` with `postgres` 3 and 4 (installed in a temp prefix, never in node_modules: #420) | `src/postgres/`, `test/runtime/` or `scripts/test-real-postgres.ts` changed (needs Docker)                           |
| `quick-starts`        | `npm run docs:quick-start` (the quick starts against the packed packages)                                                                                            | any `package.json`, `package-lock.json`, `tsconfig.build.json` or the packaging scripts changed                      |
| `packed-entry-points` | `npm run test:packed-entry-points` (RUN-20: the three entry points of the packed package, a project without `postgres`)                                              | any `package.json`, `package-lock.json`, `tsconfig.build.json`, the packaging scripts or an entry `index.ts` changed |
| `typecheck-bench`     | `npm run typecheck:bench`                                                                                                                                            | `src/`, `test/bench/` budget files or `scripts/typecheck-bench.ts` changed                                           |
| `editor-budget`       | `npm run bench:editor:check`                                                                                                                                         | `src/core/` or a migration, view or DDL parser file changed                                                          |

Output is quiet: every job writes `.logs/gate/<job>.log`. A `*.test-d.skip.ts` file holds Checks written before their feature; the gate prints `skipped Checks: N errors` for them and does not fail on those errors (a crash or a config error still fails). The last line is always exactly one of

```text
gate: ok build test-ci migrations-tests ts6-guard nest-node22 skipped-checks
gate: FAIL <job>
```

and the exit code matches (0 or 1). The gate stops at the first failing job.

Environment: `GATE_BASE` (ref to diff against, default `origin/sqlite-pg/main-track`), `GATE_ALL=1` (run every job), `GATE_ONLY=a,b` (run only the named jobs), `GATE_WRAP` (a command prefix for every job, for example `nice -n 19`).

## `scripts/deliver.sh`

`bash scripts/deliver.sh ["merge message"]`, from the clean worktree of the branch to deliver: takes a lock (`~/.cache/dbtyper-deliver.lock`, so the integration branch cannot move while the gate runs), fetches, checks out `origin/sqlite-pg/main-track` (detached), merges the branch into it with `--no-ff` (always a merge commit), runs `npm run gate` on that merge commit, and pushes exactly that commit only when the gate exited 0 and its last line is `gate: ok ...`. `DELIVER_DRY=1` does everything but the push; `DELIVER_TARGET` and `DELIVER_LOCK` override the branch and the lock file. If the integration branch moved anyway, the script stops before the push: merge it into your branch and run the script again.
