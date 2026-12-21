# dbtyper code lead: handoff

Branch `sqlite-pg/lead` (orphan; never merged into the product). It holds the code lead's state, so that nothing important lives only in a Claude session (owner, 2026-12-04: "i dont like that smth more or less important stores in claude session, not in git"). The live dashboard stays in `~/work/dbtyper/STATUS.md` (local, not committed); everything in it that matters is here too.

Last update: 2026-12-11.

## First steps for a fresh session
1. Read this file, then `~/work/dbtyper/STATUS.md`, then `lead/brief-a.txt` (the agent brief template).
2. Load the skills `project-lead` and `spec-driven`.
3. The bus sends messages to Claude sessions under the name "bus".
4. Crons: none are needed while idle. When background agents run, create the watchdog
   `4,19,34,49 * * * *` with the prompt: `Watchdog: check running background agents (<names>), act on finished/stuck work, update ~/work/dbtyper/STATUS.md "Running right now"; silent one-line if no change. Delete this cron when nothing runs.`
   Delete it when nothing runs.
5. `git -C ~/work/dbtyper/code fetch -q`, then check the SHAs below against origin.

## State (2026-12-11)
- 2026-12-14 owner rule (via Liavon): TS code uses node:fs/promises only; no eslint-disable at all (noInlineConfig). Enforced by lint since main-track 77d55d76 (#344). Held branches must pass the new lint when refreshed/delivered; anything truly sync goes to the owner, never suppressed.
- 2026-12-14 second owner rule (#345, main-track 0fd3cb85 + 031cd2e1): old Node APIs banned by lint (web standards, */promises modules, deprecated util/Buffer/domain/punycode, CJS require/__dirname/createRequire). util.promisify allowed; http createServer allowed.
- 2026-12-14 third owner rule (#346, main-track 65786050; spec 5637da1 SQLT-1/TEST-9, SPEC_SYNC a587f80c): Node >= 26 everywhere (engines, CI, target es2025, lib esnext). tsx kept only for decorator code (nest). main still pins CI Node 24 until the next promote; bison-track left frozen at 24 (#127).
- DONE a5c1ea1b: tsconfig target dropped (dist identical), lib esnext kept; import.meta.dirname/filename/main everywhere, lint catches new URL(…import.meta.url) + argv[1] main check.
- 2026-12-15 owner (via xata): queryUntyped/streamUntyped rows become Record<string, unknown> (no public any). dbtyper-spec is changing DRV-3; implement on its `spec pushed` via the normal sync, then drop the sql-database.ts no-explicit-any lint override.
- 2026-12-15 owner (TG #7324): shipped code supports Node >= 22.13 (spec 8694b2b SQLT-1/TEST-9, SPEC_SYNC 12ad4dc2; replaces the 26 floor for the package). Dev tooling/examples stay 26; CI matrix 22+26. #348 delivering. Spec PRs #30 #31 #32 #33 #41 #44 #50 #11 owner-approved (TG; #11 «tx уручную» #7328), merges wait for his spec-console line. Keep their builds held until `spec pushed` for the merges.
- 2026-12-15 owner (TG #7333): NO promote to main. main stays frozen (f2821e4); all delivery = sqlite-pg/main-track. rc-a/rc-b/promote dropped (rc-a branch left as is). GitHub default branch stays main (owner TG #7340, 2026-12-15): do not change. Spec TEST-9 wording → main-track (asked dbtyper-spec).
- 2026-12-15: #348 merged 1fcf0ed9 (shipped code Node >= 22.13, build ES2024, CI matrix 22+26, PR trigger main-track). Bench fix 23720963 (Zod 4 unknown keys optional). IDE latency report reports/ide-latency-2026-12-15.md (main-track ~15% slower cold hover; same warm). #348 issue still OPEN + worktrees wt/node22, wt/deliver-node22 left: the agent's close+cleanup command was denied by the classifier — owner decides. Refresh of held branches (not-null-narrowing, untyped-migration, user-functions, aggregate-nullability, typed-json) onto main-track running.
- 2026-12-15 evening: spec b8a34e4 synced (SPEC_SYNC a93704b7; issues #349-#352, updated #222 #224 #272). Delivered to main-track: #352 narrowing ab1b8bfe, #353 lint memory 3f9ed69c (lint 4.4GB→1.8GB), #222 untyped migration 2990986d, #224 user functions 6124c405. Test config 22.84M → 25.77M instantiations (feature cost). Running: #349 RUN-62 implementer (tests-first by another agent on feat/untyped-unknown 4b3195ba). Then #350 runtime schema, #351 transactions (chain). typed-json refreshed locally only (wt/rf-typed-json 8df9d05b), waits #39 12-25. #354 fresh-checkout lint open.
- 2026-12-15 late: #349 0d5d5e11 + RUN-62 follow-up b69e9ec9 (spec f0f9af0, SPEC_SYNC 0b3816eb); #350 runtime schema 14dddcab (db.withSchema, +0.46% inst; note: implementer also wrote Check tests for UX-9/STMT-17/ERR-6 itself — §6.5 says another agent; review them if touched). Running: #355 scanner $-in-identifier + false 2223 + RUN-54 cast + dialect.ts split; #351 transactions test-first on feat/transactions.
- 2026-12-15 night: #355 c6f5b0d6 (scanner $-in-identifier, DROP SCHEMA 2223, dialect.ts split; spec 25e602f SCHEMA-Q15 A). #351 transactions 1b5aac1d (db.transaction(fn|options,fn), tx.transaction savepoints, driver transaction hook; reviewer found+fixed 5 bugs; PG ran 789/0 skipped). Spec 6348bef + 84373eb as-built; SPEC_SYNC 89929fae (planned 84373eb). Open: #356 (PG tx cursor hang, RUN-37 two sources), #354 fresh-checkout lint, #343, #326, #334b, #330. Held: typed-json (local wt/rf-typed-json 8df9d05b, waits #39 12-25), the 12-25 set. Smell: null-prototype `.map(r => ({...r}))` copied inline in many tests → shared helper.
- Owner rule 2026-12-14: a standard feature Node 26 lacks → use it + targeted core-js polyfill (`import "core-js/actual/<feature>"`), never avoid it or hand-write a helper. «Remove polyfills» = only for what Node 26 has. In src/ (published) a polyfill adds a runtime dep for users: tell the spec session (packaging) when the first one lands.
- Track A integration branch `sqlite-pg/main-track` 5a8c76ac (CI green on 5a8c76ac). Base `sqlite-pg/base` 2b7ede29 (SPEC_SYNC planned d92ba59). dev b01ebbb, main f2821e4 (both old: nothing promoted since).
- 2026-12-10 day: langgraphjs follow-ups #335 e0c6cd44, #336 5d4e537c (public CheckedSql/QueryRow/GetQueryError/DbtyperError), #337 50f445c8 (querySync/streamSync, driver `synchronous: true`); #334 part a d871fa7f+6e01d5e2 (3651, strict json/jsonb), part b on held feat/correlated-subqueries-334 49c99089 (#334 stays open). Perf (owner ask): #340 a7d31995, #338 d56cfd05, #339 54693542, #341 5a8c76ac; test config 25.9M → 22.8M instantiations, schema chain ≈ −20%, report −30%, erroring query ≈ −50%. Report ~/work/dbtyper/reports/perf-2026-12-10.md. #326 open (findings 0fb9b4a2). #330 held (conflicts with user-functions, typed-json).
- Open owner question (asked in console 2026-12-10): send 'schema behind a generated declaration file' (hover ≈ −85%, #219 option 1) to the spec session as a design question?
- Release candidate `sqlite-pg/rc-a` **8b5537e**: all 4 CI jobs green, 599 tests. Release note `lead/rc-a-2026-11-19.md`, "Update 12".
  Track A is ahead of it only by 4cd061a (done-check start script, tooling).
- Night run 2026-12-09/10 done: #314–#327 fixes merged; next: PGT-53/54 on held feat/correlated-subqueries (spec bd00ebf, allowed), #330 COALESCE (held-branch conflict), #326. Owner decisions added: spec PR #44 runtime schema (items 181–185), STMT-Q5 compile error, LICENSE.

- 14-day silent acceptance (owner via xata 2026-12-11, spec cf515f9): on 2026-12-25 the spec session merges non-listed design PRs (#8 #16 #37 #38 #39 #42 among ours, plus #48 #49) unless the owner objects; then deliver their held branches (refreshed by #342) to main-track. Product-shaping PRs (#30 #31 #32 #33 #35 #41 #44) still wait for his answer.

- Owner answered the product-shaping list P1–P10 on 2026-12-11 (spec 7f097c6): all A / «ok as now» except P6 CORE-Q4 = B (non-null narrowing from comparisons, LIKE, IN, BETWEEN in top-level AND of WHERE/HAVING/INNER JOIN ON). The spec session will merge PRs #44 #33 #41 #31 #32 #11 #10 (and #30 after P6); each arrives as `spec pushed` → sync → issues, and the matching held branches land. #35 still waits for him.

- P6 CORE-32 narrowing (spec PR #30 406fdcc): built and gated on feat/not-null-narrowing e194926d (66+ Check assertions pass; 28 older assertions follow CORE-32; EXPR-12 PG IS TRUE/UNKNOWN; spec design 2af1283; +1.2% test config, joins −3…4%); held until the spec session says `spec pushed` for the 8 merges (#30 #31 #32 #33 #41 #44 #11 #10), which wait for the owner's confirmation in its console.

## Waiting on the owner (Vadzim)
1. Promote rc-a 8b5537e: he must type "promote rc-a" in the code lead's console himself; a relayed yes is not enough. Then: rc-a → base → dev → main by the exact green SHA, merge main back into dev, report to xata.
2. Before an npm publish: the LICENSE holder's name (#127 item 4; package.json says ISC) and a version bump (npm has 0.0.4). CHANGELOG.md has an Unreleased draft.
3. Spec PRs (dbtyper-spec): merge #30 and #31 first (built and released in rc-a, but spec main lacks CORE-24..29 / PARAM-20..25). Then the held designs below.
4. #127: item 2 (track B: keep as a tag and stop), item 6 (old agent/editor folders: delete or keep).
5. Product questions are on dbtyper-spec issue #2 (owned by the spec session).

## Held branches (built, gated green, refreshed with track A 5a8c76ac on 2026-12-11 by #342 — refresh again after each batch of main-track merges; merge only after the owner approves the spec PR)
| Issue | Branch | Spec PR | Design branch @ SHA (2026-12-10) |
|---|---|---|---|
| #237 Check LIM-3 (500 steps) | feat/lim3-check @ 83e9b74c | #8 | design/limits bca2770 |
| #256 correlated subqueries + LATERAL (+ PGT-53/54 LATERAL functions, jsonb_each; #334 part b) | feat/correlated-subqueries-334 @ fea0e874 (deliver this, not feat/correlated-subqueries) | #16 | design/correlated-subqueries e80547b |
| #222 untyped migration step | feat/untyped-migration @ 0a226d3e | #32 | design/untyped-migration 776ba34 |
| #224 user functions (option C) | feat/user-functions @ 62c276d1 | #33 | design/user-functions 712ff69 |
| migration import prototype | feat/converter-proto @ 454df998 | #35 | design/migration-converter 594c4ef |
| #259 corpus gaps | feat/corpus-gaps @ 4e95f23c | #37 | design/corpus-gaps de3b500 |
| #280 VS Code highlighting + docs/editors.md | feat/vscode-highlight @ edaa7899 | #38 (EDIT-1..10) | design/editor 9a522f8 |
| #269 aggregate nullability | feat/aggregate-nullability @ a80fdb4f | #39 | design/aggregate-nullability 7d88470 |
| #272 typed JSON (stacked on #269) | feat/typed-json @ e81e6ff6 | #41 | design/typed-json 46bf659 |
| #295 query-corpus gaps | feat/query-corpus-gaps @ 5dda05b4 | #42 | design/query-corpus-gaps 2ebd906 |
Pairwise conflicts between them: `lead/held-conflicts.md`. Error codes they take: `lead/reserved-codes.txt`, mirrored in spec RESERVED.md (METHOD v0.9 §6.8): new codes are requested from the spec session, which adds them there first.

## Owner rules (dated; quotes are his words, relayed by xata where marked)
- Goal: "давесці dbtyper да прадакшэна як мага бліжэй".
- Code lead only; the spec belongs to the dbtyper-spec session. The spec clone is read-only (fetch and `show origin/…` only). Product questions go there as SPEC-Q ("options A/B; took A"); code-side decisions go to dbtyper#127.
- Push only to `sqlite-pg/*` and work branches, never main or dev without his typed "promote rc-a". Never touch ~/work/jsql or ~/work/jsql2. New repos are private by default and need his OK. Never commit secrets or personal data.
- Merge, never rebase or force; --no-ff merges; never `git stash`; never `git checkout` in ~/work/dbtyper/code (worktrees only).
- Spec design PRs: build on them only after his go; otherwise build on a held feature branch and do not merge.
- Pace: drive the backlog hard, parallel where independent; questions never stop work (take option A). At most 10 subagents. Fable for hard design, spikes and reviews; Opus for tricky type-level work; Sonnet for routine.
- Research outside first (2026-12-01): before designing or picking work, search HN, Reddit and GitHub issues of similar tools; cite links.
- Heat (2026-12-02): thermal guard is installed; heavy commands go through `lead/heavy.sh` (2 slots, nice 19); avoid extreme parallelism.
- rc-a churn (2026-12-02, xata): refresh rc-a only for a real bug until he promotes.
- Done-Checker (2026-12-03, xata): a DONE can be false until specflow's fix lands; never close an issue on it without reading the evidence. Command: `lead/done-check-flags.txt`; PG-only clauses: `lead/done-check-notes.txt`.
- Tokens (2026-12-03, xata): when the weekly budget is nearly spent, finish running work and start nothing new until the reset.
- Lead hygiene (2026-12-04, xata): check subagents and background shells periodically; stop finished or stale ones.
- gh auth may fail after a reboot until the owner logs into GNOME (2026-12-04): keep working locally, push over SSH (works), and retry gh the next time it is needed. (gh-later was removed: "over-engineering".)
- Persistence (2026-12-04): this file and the files next to it are committed the same turn they change. Past ~150k tokens of context: rewrite this file, commit, restart fresh in the same tmux window.
- Every GitHub text starts with "dbtyper lead:".
- Signal Desktop proof (#148): local clone only, nothing published, AGPL kept; its SQL never goes into the dbtyper repo.

- 2026-12-15 (xata): the spec repo IS the architecture; every spec .md is binding. Design decisions go into the spec through the spec flow; code ARCHITECTURE.md is ONLY a 1–2 line redirect with a link to the spec (no module map). Done: spec ae308c3 holds it all (codebase/modules.md, runtime-core RTC, code-rules CODE); main-track 794b1ecf cut the file to the redirect and dropped public links to it; then owner TG #7600: a PUBLIC repo has a reasonable ARCHITECTURE.md or none, never a redirect to the private spec, so main-track a6d44191 deleted it. Decide again once the spec is publishable.

- 2026-12-15 (xata): never use `session send`, `session new/close` or tmux send-keys into another session (only xata may). Talk to other sessions with SendMessage by session name.

- 2026-12-15 (xata, owner Q1 public history): commits in main stay as they are (main is public and frozen, never rewritten). Branches not in main (main-track, work branches) may be rewritten before they reach main, e.g. into a clean replacement line. Clean only real personal data (family or personal details, secrets, private ids), not cosmetics; home paths are tolerable and get fixed only when the branch is rewritten anyway. Before any branch goes into main: scan it for real personal data and rewrite its history if needed.

- 2026-12-15: spec clean-up (#51, 73d02ed) left only architecture in the spec repo; spec DECISIONS/HANDOFF/RESERVED are gone. Error-code reservations: ask dbtyper-spec (its lead notes). 77 IDs deleted, none renumbered; code still cites a few answered Q-ids (SQLT-Q23, RUN-Q20, ERR-Q5, STMT-Q3, FN-Q1) next to the live IDs: harmless, drop when those lines are touched.

- 2026-12-15: architector review (arch-review/tasks/dbtyper.md) done on LOCAL arch/cleanup eeffb3c9 (wt/arch-cleanup, gate green): notes and DECISIONS.md deleted (rules in spec 426ee59; briefs now say no DECISIONS.md), 4 design docs moved to spec (RTC-6, TEST-19, TYPE-19), SUPPORTED-SQL/ERROR_CODES fixed, owner attributions removed, public self-contained ARCHITECTURE.md. Waits for owner go to push and merge into main-track. CLAUDE.local.md (local spec pointer) not created: needs owner OK.

- 2026-12-15: dbtyper-spec now merges design PRs itself (owner queue A), order #26, #19, #22, #24, #39, #37, then #8/#38. On each "spec pushed" for one: deliver its held branch (refresh onto main-track first). Cites of their IDs in code stay until they merge (architector criterion 12). arch/cleanup publish gate (architector): after #19 #22 #24 #39 #8 #38 merge, run the cited-ID check vs spec main (must be 0 unresolved) and report the count to architector; plus owner OK for CLAUDE.local.md and owner go to push.

- 2026-12-21: personal email removed from both package.json author fields on main-track (99afc6da; code-keeper review). Owner (via code-keeper): an email in package.json author is ok, so main and npm stay as they are; the main-track change stays.

- 2026-12-21: queue: #269 aggregate-nullability DONE (main-track 4c36118b); feat/typed-json delivering (agent) (spec #41 already merged, all IDs on spec main; local refresh in wt/rf-typed-json 8df9d05b, re-run lint); then feat/corpus-gaps (spec #37 merged 246e3d6: renames EXPR-23→EXPR-32, SQLT-78→SQLT-79; SEL-43 any FROM item after a comma, SQLT-72 changed, PG json_each after a comma is 2200). Serial: corpus-gaps conflicts with aggregate/typed-json in parse-select-finish.ts. Spec next: #8 limits (feat/lim3-check), #38 editor (feat/vscode-highlight). #360 and #359 agents running. After corpus-gaps: correlated-subqueries-334 (spec #16 merged), then #362 error positions (Fable design first; one helper at sql-query-types.ts CheckSqlValid*) and #363. Also #259 comment: EXPR-9, EXPR-11, SEL-11 unbuilt/untested. #8 limits held for owner (lim3-check stays held). #360 part done dab79d2a (EXPR-27, CORE-16 2510 via ValueMismatchError in parse-column-default.ts; corpus-gaps conflicts on that line: keep ValueMismatchError; PGT-40 incl. pkey suffix comes with corpus-gaps). Then feat/query-corpus-gaps (spec #42 merged e29a41b; CORE-Q10 changes built 2405 behaviour). #141 postgres 4 agent running. #364 information_schema agent running. Spec #8 limits and #38 editor are HELD for the owner (lim3-check, vscode-highlight stay held; architector ID gate open for LIM-5/15/19/20, EDIT-12). When #38 merges: ERR-28 wants applyUntyped (not queryUntyped) in the error text inside apply steps (e.g. dbtyper-error.ts 2051). #359 done 8d670407 (failing Checks → bug #367, after the held deliveries). New spec issues: #364 information_schema (agent running), #365 pgvector/FTS (after #295), #366 SQLite FTS5. typed-json DONE 3fbf7e10 (#272 + #273–#277 closed; test config 26.56M→29.74M instantiations, non-JSON files +0.008%); follow-ups #368. corpus-gaps delivering (agent). wt/rf-typed-json removed. #364 DONE 33f2a4de (Check tests agent running). #141 postgres-4 part DONE 0553a467 (gate slip: pushed before gating that exact commit, re-gated green after); Check test for PGT-36 still to write (separate agent). #369 docs agent running. Bugs: #367, #370. corpus-gaps DONE 279f7dbe (#259 + #260–#265 closed; #270 SEL-45 open; +3.1% inst.). #360 closed. TODO Check tests EXPR-9, EXPR-11, SEL-11 (separate agent). correlated-subqueries-334 delivering (agent). #369 part 743d6a7. #369 part DONE 743d6a79 (rest listed on #369). Gate slips #141 and #369 (push before gate) → brief-a step 1 tightened. correlated-subqueries DONE 30482cd3 (#256, #334 closed; +2.7% inst.; CORE-31 left to qcg). Check tests batch fc3539cf (PGT-36, RUN-20, EXPR-9/11, SEL-11, CORE-29, SQLT-77; RUN-20 import clauses untested, noted #141). query-corpus-gaps #295 delivering (agent, spec e29a41b). Unconfirmed TS2589 on `from d, lateral unnest(d.tags) t` in a large file. query-corpus-gaps DONE 65bf97a6 (#295 + #296–#301 closed, #302 Checks pass; +7.4% inst., 795 tests; 2609 obsolete). ALL HELD BRANCHES DELIVERED. Wave: #367+#370 (Opus), #368 (Sonnet), #369 rest (Sonnet), Fable review pass → design issue. Then #362→#363, #365, #366, arch/cleanup publish gate. Review #372: 40 findings (S22 M17 L1), 5 disjoint batches; run them AFTER #367 and #368 land (parser overlap; #368 already fixes the aggregate-in-call finding). DECISIONS.md private refs: gone with arch/cleanup. #371 per-query cost +0–2%. #369 DONE b9349c93. #367 part e2b9f937, #370 closed (§6.5 slip: implementer edited SEL-22/SQLT-6/stmt-18-19/sqlt-25 tests → test agent verifies). Wave: #372 batches 1,3(+#373),4,5 + #367 test agent. Next: batch 2 + #374 (dbtyper-error.ts) after batch 1. SPEC-Qs PGT-38 subscripts, glob alias sent.

## Delivery and gates (agents)
- Agents follow `lead/brief-a.txt`: start from a fresh origin/sqlite-pg/main-track, full gate (`npm run build`, then `npm run test:ci` through heavy), --no-ff merge, re-gate if main-track moved, close their issue after the push, remove worktrees, stop their shells.
- New error codes: check src/dbtyper-error.ts on main-track, every origin/feat/* registry and `lead/reserved-codes.txt`; append yours.
- Editor timing: compare only by interleaved A/B runs; instantiations with `--singleThreaded` (#278).

## Peers
- xata: coordinator, relays the owner. dbtyper-spec: spec session (SPEC-Qs, design PRs). The bus sends messages to Claude sessions under the name "bus".
