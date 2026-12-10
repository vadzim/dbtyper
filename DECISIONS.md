# Decisions

Technical choices made while implementing the spec. Newest first. Each entry names its issue and spec IDs.

## 2026-12-10 Schema state: `keyof` once per object, full scans over the pairs (#339, track A; perf, not spec-derived; no behaviour change)

Measured only with `--singleThreaded` instantiations (TS 7.0.2) on the #219 fixture chain (200 migrations, 40 tables), PostgreSQL / SQLite; a step was kept only when it lowered both and `test/stress/chain-repeated-ddl-*` stayed green.

| Step (src/core)                                                                                                              | Chain, PostgreSQL / SQLite |
| ---------------------------------------------------------------------------------------------------------------------------- | -------------------------- |
| Start (d56cfd05)                                                                                                             | 1,569,883 / 1,708,743      |
| `sets` wrapped in a plain homomorphic copy (the hint of #340)                                                                | 1,512,320 / 1,644,801      |
| The same copy on `Db` and `schemas` (`JsqlDbReplaceSchema`, `JsqlDbSetProp`, `JsqlDbOmitProps`)                              | 1,491,019 / 1,618,537      |
| … on the table and the columns / facts of ADD COLUMN                                                                         | 1,473,757 / 1,598,080      |
| `sets` keyed by the pairs instead of copied: `{ [K in E[0]]: FromEntries<E>[K] }`                                            | 1,447,003 / 1,560,345      |
| That shape as one alias, `ObjectOf`, in `ReplaceProp`, `OmitProp` and ADD COLUMN, instead of the copies                      | 1,417,457 / 1,522,000      |
| `JsqlSchemaSetRelation`: the tuple the old pair is matched against built once, not per pair                                  | 1,412,782 / 1,515,578      |
| `ObjectOf` for the schema object and `sets` too                                                                              | 1,410,645 / 1,513,192      |
| `AnyViewReads` (rename, DROP NOT NULL) distributed over the relation pairs, not mapped over `sets`                           | 1,392,929 / 1,495,049      |
| `JsqlDbReferencingConstraints` (DROP COLUMN, DROP TABLE) the same way                                                        | 1,369,436 / 1,482,568      |
| `ObjectOf` as the one alias of its result (second parameter with a default), exported: a declaration file can name it (#312) | 1,370,823 / 1,484,079      |

- **Result.** Chain −12.7% / −13.1%; types created 170,547 → 174,652 (+2.4%) / 184,240 → 190,415. Per query unchanged (simple select 8,797 → 8,796). Stress files: `chain-200-applies-60-tables` 3,175,201 → 2,844,826 (−10.4%), `chain-repeated-ddl-postgres` 7,066,015 → 6,214,226 (−12.1%), `chain-repeated-ddl-sqlite` 3,550,066 → 3,198,843 (−9.9%), `chain-short-deep-state` 267,302 → 263,411, `sqlt-102-long-chain` 308,671 → 307,131.
- **Why it works.** `FromEntries` is a mapped type with an `as` clause; TypeScript computes its `keyof` anew on every use, two instantiations per pair (#340). The state's readers and writers all start with `keyof` (`Tab extends keyof sets`, the `[P in keyof T]` of the next `ReplaceProp`). `ObjectOf<E>` (src/core/type-utils.ts) takes the keys from the pairs (`E[0]`, a union computed once) and only the values from `FromEntries<E>`, so the `as` clause runs once per object, when its first property is read. It beats the homomorphic copy of #340 because the copy's `keyof` still runs the clause once more. It holds the pairs only (#192): the depth tests pass unchanged.
- **Rule.** State objects are built with `ObjectOf` (`ReplaceProp` / `OmitProp` do it). A reader that visits every relation distributes a conditional type over `JsqlSchemaRelationPairs` (src/core/jsql-sets.ts) instead of mapping over `sets`.
- **Two call sites changed for the declaration check only.** `JsqlSchemaReplaceColumn` and `JsqlSchemaReplaceColumnNullability` (src/core/jsql-columns-db.ts) pass the new table through `extends infer T extends JsqlDataShape | null`: with generic arguments TypeScript cannot prove that an `ObjectOf` of columns is a `Record<string, SqlTypeShape>` (TS2344), with real ones it is.
- **Tried and dropped.** (1) The copy inline in `FromEntries` behind `extends infer O`: the chain got 12 times more expensive (19.2M / 20.3M). (2) The copy inside `FromEntries` as an alias: 1,461,350 / 1,585,026, but it renames what the exported `FromEntries` gives and needs the same TS2344 fixes; `ObjectOf` at the state's own sites went lower. (3) A copy of the schema object alone: +0.04%. (4) `ObjectOf` at the remaining `FromEntries` sites of `jsql-*` (rename type, view lineage, column facts): −193 / +26, not lower in both.
- **Not done, with reasons.** (a) "Several states per statement": CREATE TABLE and a plain ADD COLUMN already change `sets` once (what they collect on the way are `pending…` properties of `Db`); only ADD COLUMN with PRIMARY KEY or a named constraint changes it twice, and the fixture has none, so it was not measured. (b) The filter of `JsqlSchemaSetRelation` (33k of 1.41M, three instantiations per table per change) is what holding pairs costs; any object updated in place would point at the earlier state (#192). (c) The members of each new `sets` are still resolved by its first reader (`FromEntries` under `JsqlSchemaGetData`: 56k in the spike report, 16k now): two instantiations per table per state is the price of the `as` clause, and a lookup by `Extract` over the pairs would make full reads quadratic. (d) `MergeRecords` in CREATE TABLE (12.7k, 0.9%): the one-mapped-type form broke an ALTER TABLE chain when used for every table (#142). (e) `DropIndexName` (SQLite, 8 statements in the fixture) still maps over `sets`. What is left of the chain is the lexer (28%) and the DDL parsers (15%); the big lever stays the schema declaration file (#219).

## 2026-12-10 Per-query overhead: flattened columns, an erroring query parsed three times (#340; perf, not spec-derived; no behaviour change)

- **Flattened columns (~700 per query).** `database()` flattens the schema with `[K in keyof Columns as NonIndexKey<K>]` (no `[x: string]` keys in hovers). TypeScript does not cache `keyof` of a mapped type with an `as` clause: every `keyof` runs the clause again for every column, and the column lookups (`UnqualifiedColumn`, `Cols[C & keyof Cols]`, the unqualified-name helpers) do it several times per query. The flattened columns are now wrapped in a plain homomorphic copy (`{ [K in keyof Flat]: Flat[K] }`, inline so the hover text stays the same; checked with `noErrorTruncation`), whose `keyof` is its cached constraint.
- **Error path (+60%).** `ParserSyntaxOf` was a union in an alias body. Since TS 4.2 an aliased union's identity includes the alias and its arguments ([TypeScript#42149](https://github.com/microsoft/TypeScript/pull/42149)), so the same flags of two configs were two types, and so was every parse they keyed. A failing `query(sql, { … })` goes through three overload passes (subtype, assignable, error report), each with a new object type for the values and so a new `ParamsDriverConfig`: the statement was parsed three times; a valid call passes in the first round. The union is now built in a tuple and returned through `infer`, without the alias tag.
- **Result** (`--singleThreaded`, TS 7.0.2, #219 fixture, per query, before → after at `fe0988ff`). PostgreSQL: simple select 9,841 → 8,971 (−8.8%), no parameters 8,066 → 7,378 (−8.5%), insert 10,740 → 10,106 (−5.9%), 4-table join 26,958 → 24,407 (−9.5%), unknown column 15,726 → 8,367 (−46.8%), report 121,589 → 117,637 (−3.2%); schema chain −0.26%. SQLite: 11,045 → 10,093 (−8.6%), 9,229 → 8,472, 11,872 → 11,187, 30,085 → 27,527, 18,697 → 9,903 (−47.0%), 127,918 → 123,846; chain −0.30%. `bench:query`: 8,859 → 8,392, 11,734 → 11,239, 8,261 → 7,914, 7,650 → 7,378; a new shape, a select with an unknown column and a named parameter, 14,562 → 8,253 (budget 9,100 in test/infra/per-query-cost.test.ts).
- **Left.** An erroring select still returns at the point of the error, so the statement walker parses the rest (`where …`) as an unknown statement, computes its hint and drops it (about 540 per erroring query); the select parsers' error convention would need to change. The unknown-column hint (`HasAmbiguousUnqualifiedColumn`, ~1k) is the error's own work. `FromEntries` (the schema state) has the same `as`-clause `keyof` cost on the chain (#326).

## 2026-12-10 Token stream slimming (#338, track A; not spec-derived; no behaviour change)

Measured only with `--singleThreaded` instantiations (TS 7.0.2) on the #219 fixture (200 migrations, 40 tables; per query = (20 queries − schema) / 20), each step kept only when it lowered the chain and the queries. Numbers: PostgreSQL / SQLite chain, then PostgreSQL simple select / 4-table join / report query / unknown column.

| Step (src/lexer)                                                                                                         | Chain                 | Simple | Join   | Report  | Bad column |
| ------------------------------------------------------------------------------------------------------------------------ | --------------------- | ------ | ------ | ------- | ---------- |
| Start (#338 step 1 merged, 69ef2838)                                                                                     | 1,638,366 / 1,776,853 | 9,935  | 27,433 | 123,575 | 16,038     |
| Whitespace two characters per step (`SkipSomeSpaces`); after one space anything but `-` `/` ends the run                 | 1,632,305 / 1,770,791 | 9,938  | 27,436 | 123,246 | 16,041     |
| One context slot (`syntax`, `index`, `probes`, `recorded`) in the stream instead of three                                | 1,609,318 / 1,749,579 | 9,844  | 26,962 | 121,602 | 15,730     |
| `ReadToken`'s short path and the `keepWritten` test written inline (no `ReadTokenResult` / `WithSource` alias per token) | 1,589,245 / 1,730,684 | 9,731  | 26,483 | 119,964 | 15,394     |
| The word step inline in `ReadIdentWord` (no `IdentWordOf` alias)                                                         | 1,581,875 / 1,722,647 | 9,696  | 26,340 | 119,632 | 15,302     |
| Tuples instead of the `Return` alias in sql-lexer.ts / sql-lexer-read.ts                                                 | 1,575,512 / 1,715,376 | 9,672  | 26,195 | 119,146 | 15,202     |
| The `keepWritten` test once per special token                                                                            | 1,574,123 / 1,713,945 | 9,671  | 26,182 | 119,134 | 15,196     |

From before the prototype (50f445c8: 1,698,267 / 1,834,409; 9,987; 27,755; 124,754; 16,403) the chain is −7.3% / −6.6%, the queries −3…7%: inside the −5…8% the spike report expected. `tsconfig.test.json` (default checkers): 25,879,740 → 24,636,508 after the fifth step. Merged with #340 (per-query overhead, a7d31995): chain 1,569,883 / 1,708,742; per query 8,797 / 23,724 / 115,210 / 8,196 (PostgreSQL).

Tried and dropped (measured, not worth it):

- **Word pieces cut at `,` / `)`** (so `IdentChars<"email">` is shared by `email,` and `email)`): chain +0.3% with the cut on `,` only, +2% with `,` and `)`. Names are short and read two characters per step, so the cache saves less than the extra template tests cost on every word.
- **Tuples instead of `Return` in sql-lexer-chars.ts** (numbers, operators): SQLite simple select +2.3%; `Return` stays there.
- **SQLite's source text beside the token instead of on it** (a fourth `from` slot only in SQLite streams, `SourceSpan` of two streams): SQLite chain −0.4%, SQLite queries −0.6…2% (tokens stay the plain cached ones), but PostgreSQL queries +0.2%: the probe steps of `SkipToken` must then test which kind of stream they copy, and that conditional is resolved again under every `PeekToken` of a stream passed as an alias argument. A 4-slot stream for every dialect (`""` outside SQLite) cost PostgreSQL more (+0.5% per query). Worth another look only together with moving `SkipToken<M, pairs>` out of alias argument positions (parse-where-expression.ts; the alias-argument trap of the entry below).
- **Whitespace by indentation run, unrolled four tokens per step** (gql.tada): not tried; whitespace is now 1.2% of the chain.

## 2026-12-10 Lexer: a short path for an ordinary token, identifiers two characters per step (perf spike, track A; not spec-derived; no behaviour change)

- **What.** `ReadToken` (src/lexer/parser-monad.ts) tests the lexer's result once (`SpecialRead`: a lexer error, end of text, `?`, the first word of a dialect phrase, a dialect tag) and builds the stream directly for every other token; the special ones take the old steps (`ReadSpecialToken`). `IdentChars` (src/lexer/sql-lexer-read.ts) reads two characters per step while both are ASCII identifier characters.
- **Result** (`--singleThreaded` instantiations, TS 7.0.2, the #219 fixture: 200 migrations, 40 tables). Schema chain: PostgreSQL 1,697,777 → 1,637,877 (−3.5%), SQLite 1,834,016 → 1,776,459 (−3.1%); of it the short path −2.9% / −2.6%, the identifiers −0.6% / −0.5%. Per query about −1% (join 27,764 → 27,430; the 30-line report 124,716 → 123,499). `tsconfig.test.json`: 25,825,446 → 25,510,964 (−1.2%). Too small to show in a hover time on a loaded machine.
- **A trap found.** The lexer call must stay in the check position of a conditional type (`ReadTokenFromString<…> extends infer Read ? …`). Passed as an alias argument (`ReadTokenResult<ReadTokenFromString<…>, …>`) the chain cost +5.3% instantiations and +25% types: the lexer is then also instantiated where its text is still generic (SQLite-only readers showed up in a PostgreSQL profile).
- **Report.** `reports/perf-2026-12-10.md` (lead's reports directory): current numbers, the per-alias profile, ranked ideas.

## 2026-12-10 round(double precision, n) is an error; error 1932 text (#328, #329; PGT-29)

- **#328.** PostgreSQL defines `round(x, n)` / `trunc(x, n)` only for `numeric` ("function round(double precision, integer) does not exist"). A new result code `numeric-cast-float` of the catalog rows `round/2`, `trunc/2` gives numeric, and error 3650 for a `real` / `double precision` first argument, telling to cast (`round(x::numeric, 2)`). Integers still convert implicitly. Web search skipped: no design choice beyond the spec line.
- **#329.** Error 1932 is raised only for SQLite drivers (the flag `single-statement`), but its text said "runs only the first statement", which is false for better-sqlite3 (throws) and misleading next to PostgreSQL (#323). The text is now driver-neutral; the code is unchanged. STMT-Q5 stays open with the owner.

## 2026-12-09 postgresSqlDriver and several statements (#323; STMT-Q5, RUN-20)

- **SPEC-Q STMT-Q5** is open, "for now A" (lead, 2026-11-18). Options: A) type of the last statement; B) a compile error for more than one statement in `query`/`stream`. Took A and made the driver honest: `query` without parameters returns the rows of the last result set (postgres.js `unsafe` resolves an array of result sets, connection.js `query.resolve(results || result)`); a result set is told from rows by being an array itself.
- **With parameters / stream.** PostgreSQL allows parameters only in a single-statement command (the extended protocol: "cannot insert multiple commands into a prepared statement", [node-pg-native #88](https://github.com/brianc/node-pg-native/issues/88), [node-postgres #1396](https://github.com/brianc/node-postgres/issues/1396)). The driver now rejects several statements with parameters, and in `stream`, before sending, with a message that names the cause (`src/postgres/has-several-statements.ts`, read through the shared scanner: a trailing `;` or comments after it are not a second statement). The compile error the issue asks for is NOT done: error 1932 says the driver "runs only the first statement", which is false for PostgreSQL without parameters, and the type level does not see the parameters in `GetQueryError`. B would be one flag in the driver config; it waits for the owner's answer on STMT-Q5.

## 2026-12-09 `:name` right after `[` is bound (#322; PARAM-15)

- The PostgreSQL `:name` binder treated a colon after `[` as a slice bound, so `array[:a, :b]` kept `:a` and failed at run time while the type level accepted it. The "slice" class is now a word, `]` or `)` before the colon; `arr[lo:hi]` is still protected, and `arr[:hi]` (a slice with a name after `[`) does not parse at the type level (1106), so nothing is lost. Test: test/runtime/pg-param-binders-errors.test.ts. No web search: a one-character regex fix, no design choice.

## 2026-12-02 Tests and docs of the track A review (#281 batch 7, track A; EDIT-12)

- **Spec IDs in tests (E1).** The test files that cited no spec ID or only a SPEC-Q name now cite the IDs the spec has: EXPR-1 (`E'…'` strings), PGT-48 (`ALTER TYPE … RENAME TO`, also the wide-table stress test), SQLT-80 (`sqlite_master`), EXPR-33 (row comparison). This issue's own tests named IDs that do not exist in the spec (DML-21, FN-26, TYPE-18 from older code comments); they now cite DML-7, PGT-45 and PGT-48.
- **Completion cost (E2).** `test/runtime/edit-12-sql-completion-cost.test.ts` had one limit of 200,000 instantiations against measured 35…9,725, so a 20-fold regression passed. Each case now has its own limit, about 1.5 times its measured count on TS 7.0.2 (query 360 → 550, with parameters 9,709 → 15,000, stream 358 → 550, with parameters 9,613 → 15,000, apply 35 → 60).
- **Stale text (F).** The #252 note that RENAME TO is not parsed, the #268 heading (date and track), the instantiation count of the completion comment in sql-database.ts (12.97M, DECISIONS #279), `dialect-system-tables.ts` on the ARCHITECTURE map, and the line count of the not-split registry. The two misleading names (F4: `ParseCteColumnNames`, `ParseCollateTail`) were renamed in batch 6.

## 2026-12-02 Parser cleanups and messages (#281 batch 6, track A; CORE-9, SQLT-27, PGT-19, PGT-30)

- **`ONLY` (C3).** One step reads the optional `ONLY` before the ALTER TABLE name (`ParseAlterTableNameAfterOnly`, src/parser/parse-alter-table.ts) for both forms, with and without IF EXISTS; the two copies are gone.
- **Postfix words (C4, F4).** `TypedLiteralTail` tests the one list of postfix tokens (`PostfixWordToken`, now exported) instead of its own copy of the `AT TIME ZONE` tokens, so `timestamp '…' collate "C"` is read like any operand's COLLATE. `ParseCollateTail` is renamed `ParsePostfixWordTail` (it also reads AT TIME ZONE / AT LOCAL).
- **USING list (D1, F4).** The CTE column-list parser also read `JOIN … USING (…)` lists (#254) and said 1111 "Expected CTE name in WITH" for a bad one. It is now `ParseParenNameList` with the list kind as a parameter; a USING list reports 1206 "Expected column name in JOIN … USING (…)".
- **Reserved word as a column name (D2).** In SQLite `create table t (index integer)` was 1206 "Expected column name in CREATE TABLE". A word the dialect reserves (lexer fact `reservedNames`, #253) is now the new 1227 "`index` is a reserved word in SQLite; quote it to use it as a name: "index"". Only the failing path reads the mark. Other name positions keep their codes.
- **Codes.** 1227 (free on every `origin/feat/*` registry and in reserved-codes.txt; 1225 is a gap of unknown history, left alone).

## 2026-12-02 Parenthesized queries: `INSERT INTO t (SELECT …)`, `WITH` inside parentheses; literal items keyed by name (#281 batch 5, track A; DML-21, EXPR-17)

- **INSERT (A7).** After the target, `(` followed by `SELECT` or `WITH` is a parenthesized query with no column list (`INSERT INTO t (SELECT …)` was 1206 "Expected column name in INSERT column list"); a column name can be neither word, as both are reserved in both engines. `((SELECT …))` is not covered.
- **`WITH` in parentheses (A7).** One reader of the query inside parentheses (`ParseInnerQuery`, src/parser/parse-select-subquery.ts) takes `SELECT …` or `WITH [RECURSIVE] … SELECT …` for every parenthesized query: `CREATE VIEW v AS (WITH …)` (was 1101 "Expected SELECT in subquery"), a scalar subquery, `IN (WITH …)`, `EXISTS (WITH …)`, a set-operation arm. The scalar-subquery branch of the expression parser tested `with` as a keyword token, which the lexer never makes (`with` is a word): that branch was dead; it reads the word now.
- **Literal items (C2).** `LiteralItemAsts` (#243) derived the output name of a string literal item a second time; it now takes the names the list computed (`Names`, by position), so the two cannot drift.
- **Cost** (`--singleThreaded`, tsconfig.test.json, without the new test file): 20,442,311 → 20,445,214 (+0.01%).
- **SPEC-Q DML-21.** `INSERT INTO t (SELECT …)` and `WITH` in a parenthesized query have no spec line. Options: A) the engines' behaviour (accepted, typed as without the parentheses); B) keep the errors. Took A.

## 2026-12-02 ALTER TYPE: the rename walk, and errors that say what to do (#281 batch 4, track A; PGT-13, TYPE-18)

- **Rename walk (A4).** `JsqlDbRenameEnum` rewrote every string of the schema equal to `schema.old`, so an enum label `'public.mood'` became `'public.mood2'` after `ALTER TYPE mood RENAME TO mood2`. A string is now renamed only inside a `user_types` object (the `schema.type` marks of TYPE-18); enum column shapes are matched by their `arg` as before.
- **Not an enum (A8).** `ALTER TYPE <domain or composite> …` was 3207 "Type does not exist or is not an enum; use IF EXISTS": the type exists and IF EXISTS does not help (with IF EXISTS it was even skipped silently). Now such a type is the new 3216 "Type x is not an enum; ALTER TYPE changes enums only here: drop the type and create it again", with or without IF EXISTS; 3207 is for an absent type only and says "Type does not exist; use IF EXISTS". PostgreSQL can rename a composite type ([ALTER TYPE](https://www.postgresql.org/docs/current/sql-altertype.html)); dbtyper does not yet, hence the drop-and-create hint.
- **3215 (D3)** now names the next step: "pick another name or drop that type first".
- **Codes.** 3216 (free on every `origin/feat/*` registry and in reserved-codes.txt).

## 2026-12-02 PostgreSQL's operators as rows; bare `current_schema`; `*_array_elements_text` nullable (#281 batch 3, track A; DLCT-4, PGT-24, FN-1, FN-26)

- **Operators (C1).** PostgreSQL's `->`, `#>`, `->>`, `#>>`, `@>`, `<@`, `?`, `?|`, `?&`, `&&`, `||` and jsonb `-` were conditional code in the shared resolver (`ResolveBuiltinCustomOp`, `JsonbConcat` / `JsonbDelete`), and PostgreSQL's `operatorRows` fact was `{}`. They are now rows (`PostgresOperators`, src/parser/postgres-functions.ts) of the same grammar as `SqliteOperators`, read by the one resolver; their rules are named result codes `op-json-path`, `op-contains`, `op-key-test`, `op-concat`, `op-jsonb-delete` (src/parser/function-catalog-operators.ts, which replaces resolve-operators-jsonb.ts). `-` is a row too: the arithmetic resolver reads the dialect's `-` row only when neither the numeric nor the datetime rule applies, so SQLite (no row) gives 2501 as before. A string-literal operand is passed as `untyped` (#242: `jsonb || '{…}'` is jsonb). An operator no row lists is `unknown`, as before. No result changes.
- **`current_schema` (A6).** PostgreSQL reads the bare word as the call ([System information functions](https://www.postgresql.org/docs/current/functions-info.html); `CURRENT_SCHEMA` is a reserved keyword there). A new arity `bare` in the row grammar (no arguments, also written without parentheses) marks it; a single name that is no column and whose catalog row has that arity resolves as the call (`BareCallOr`, src/parser/resolve-expression-ident.ts), so only the failing path pays. `current_schema(1)` is now 3600 (it takes no arguments). SQLite has no such row: 2300 as before.
- **`jsonb_array_elements_text` / `json_array_elements_text` (A5).** A JSON `null` element comes back as SQL NULL ([JSON functions](https://www.postgresql.org/docs/current/functions-json.html)): nullable (`null`) instead of `non-null`.
- **Cost** (`--singleThreaded`, tsconfig.test.json, without the new test file): 20,342,926 → 20,353,918 (+0.05%: the operator rows go through the catalog result reader, and every unknown column of the error tests asks for a `bare` row).
- **SPEC-Q FN-26.** Bare `current_schema` has no spec line. Options: A) PostgreSQL's behaviour (the call); B) keep 2300. Took A.

## 2026-12-02 Row values in IN, against a subquery, IS DISTINCT FROM, IS NULL (#281 batch 2, track A; EXPR-33, SPEC-Q EXPR-Q8)

- **What.** `(a, b) [NOT] IN ((1, 2), …)`, `(a, b) [NOT] IN (SELECT x, y …)`, `(a, b) op (SELECT x, y …)`, `(a, b) IS [NOT] DISTINCT FROM (c, d)` and, where the new dialect fact `rowNullTest` allows it, `(a, b) IS [NOT] NULL` are typed instead of 2607 (all valid in PostgreSQL; SQLite runs all but IS NULL, "row value misused", checked in node:sqlite). 2607 now says where a row is allowed and what to do elsewhere; 2608 also covers a list row or a subquery of another width.
- **How (also B3).** The parser writes each form with existing nodes, one node per item position (`parse-expression-row.ts`): a comparison is an AND (OR for `<>`) of the pairs; an ordering comparison is now typed as the AND of the pairs instead of `a < c OR (a = c AND …)`, which copied every non-last pair into two nodes and resolved it twice; IN a list is one IN per position over that position of every row; a subquery is split into one single-column select per output column (`order`); IS NULL is the AND of the item tests, so `(a, b) IS NOT NULL` narrows both (CORE-24, true in PostgreSQL: no item is NULL). Typing, parameters, nullability and narrowing need nothing new, and every item is resolved once. The nodes are the typing form, not the meaning (an ordering comparison narrows nothing in either form).
- **Not covered.** A row in BETWEEN, with ANY/ALL, and `ROW(…)`.
- **Cost** (`--singleThreaded`, tsconfig.test.json): 20,172,316 → 20,163,572 without the new test file (the ordering form resolves each pair once).
- **SPEC-Q EXPR-Q8.** EXPR-33 says 2607 "for now" for a row in IN or against a subquery. Options: A) the engines' real behaviour, typed (EXPR-Q8 B); B) keep 2607. Took A, as the #281 review asked.
- **Research.** Tuple IN is the usual way to match composite keys, and tools add it on request: [jOOQ, IN predicate of degree N](https://www.jooq.org/doc/3.22/manual/sql-building/conditional-expressions/in-predicate-degree-n/), [go-jet discussion #224](https://github.com/go-jet/jet/discussions/224), [Rails: array of pairs in WHERE IN](https://discuss.rubyonrails.org/t/new-feature-support-array-of-pairs-in-where-in/73580).

## 2026-12-02 Lexer: marked words and `AT TIME ZONE` behind the dialect's lexer facts (#281 batch 1, track A; DSEL-5)

- **Marked words (B1).** The keyword fast path of `ReadIdentWord` sent every word of `NameMarkWords` (`like`, `end`, `offset`, `over`, `rows`, …) through `ReadPlainWord` in both dialects, though only SQLite marks them (#278 left it for a lexer change). Now such a word asks `SlowKeyword<word, dialect>`, which reads the chain's own lexer facts (`nameKeywords`, `reservedNames`) and is computed once per word and dialect; a PostgreSQL chain keeps the fast path. A first try put the dialect's facts straight into the per-occurrence check (`Lowercase<Text> extends "left" | "right" | <facts of Syntax>`): +8.6k / +14.7k instantiations on the report program, since the union is then instantiated at every word; dropped.
- **`AT TIME ZONE` (A3, B2).** A new lexer fact `atTimeZone` (PostgreSQL `true`, SQLite `false`). Without it `at` is always the plain word, so in SQLite `select at local from e` is the column `at` with the alias `local` (was 1007; SQLite has no `AT` keyword: [SQLite keywords](https://www.sqlite.org/lang_keywords.html)), and `at time zone` tags the word with `pg-at-time-zone`, so the 1900 of DSEL-5 now comes from the lexer like the other tagged constructs; the expression parser's own dialect check is gone. SQLite still reads one word ahead after `at` (that is what keeps the 1900); the word is rare.
- **SPEC-Q DSEL-AT-LOCAL.** No spec line for `at local` in SQLite. Options: A) SQLite's real behaviour (column `at`, alias `local`); B) keep 1007. Took A.
- **Cost** (`--singleThreaded`, DECISIONS #278 rule). #219 report program, PostgreSQL / SQLite: 1,763,702 → 1,760,815 / 1,904,040 → 1,902,648. tsconfig.test.json: 20,159,238 → 20,157,266 without the new test lines, 20,172,316 with them.

## 2026-12-02 Completion inside a query string: NoInfer around the check types (#279, track A; bug; EDIT-12 (held spec PR #38), LIM-20)

- **Cause.** On Ctrl+Space inside a string argument, TypeScript's string completion resolves the call a second time with inference blocked from that argument ([PR 54121](https://github.com/microsoft/TypeScript/pull/54121)) and infers `Stmt` from the parameter type into itself, which walks the whole generic parser: 12.97M instantiations per request (TS 6 language service, one-table schema; found by the completions spike, ab34647). Slow inference through a large generic parameter type is a known TypeScript cost ([TypeScript#45405](https://github.com/microsoft/TypeScript/issues/45405)); `NoInfer` (TS 5.4, our minimum) is the documented way to keep a position out of inference ([5.4 notes](https://www.typescriptlang.org/docs/handbook/release-notes/typescript-5-4.html)).
- **Fix.** The check type and the error branch of `query`, `stream` (both overloads each) and `apply` are wrapped in `NoInfer<…>`; `Stmt` / `Source` is inferred from the argument alone, as before. No type result changed (full test suite), no error position moved (UX-6 tests).
- **Cost of a completion request.** `test/runtime/edit-12-sql-completion-cost.test.ts` (TS 6 language service in memory, deterministic): 12,973,616 → 360 instantiations (query), 13,025,709 → 9,725 (query with parameters), 12,975,862 → 358 (stream), 12,976,996 → 35 (apply); the test fails above 200k.
- **Latency, #219 fixture, interleaved A/B** (two worktrees, base 1 / fix 1 / base 2 / fix 2, median of 3, PostgreSQL / SQLite): after an edit tsserver 6 19,309–21,868 → 2,139–2,915 ms, TS 7 LSP 3,336–4,016 → 799–1,100 ms; cold tsserver 6 17.8–20.4 s → 2.9–3.9 s, TS 7 3.4–3.9 s → 0.86–1.14 s; warm unchanged (TS 7 42–51 ms, tsserver 6 107–143 ms). After an edit the request now costs what a hover after an edit costs (the migration chain is rebuilt by the new checker).
- **bench:editor.** A third request kind, `sql completion`: Ctrl+Space inside the report query (after `limit 5`). `--check --completion` gates it: warm at most 150 ms (EDIT-12), after an edit the LIM-20 hover limit. Not yet in the CI job (EDIT-12 is held). SPEC-Q EDIT-12: "≤150 ms for any completion request inside a query string on the LIM-20 fixture" cannot hold right after an edit, because every edit rebuilds the 200-migration chain (0.8–1.1 s on TS 7, 2.1–2.9 s on TS 6, the same as a hover). Options: A) 150 ms for a request on an unchanged file, the LIM-20 hover limit after an edit; B) 150 ms after an edit too, measured on the schema-as-`.d.ts` variant of the fixture; took A.
- **Instantiations.** `tsc -p tsconfig.test.json --extendedDiagnostics`: 22,176,969 before; 22,090,898 after without the new test file (−0.39%); 22,074,702 with it (TS 7 splits files across checkers differently, see #267).

## 2026-12-02 Editor hover after an edit: no regression between rc-a 877ef2f and 62bd343 (#278, track A; LIM-20, P-12)

- **Bisect.** Every merge of `0cc80a8..22d49d2` (23) on the #219 fixture, TS 7, one checker (`--singleThreaded`, a tsconfig with `report.ts` only: the schema chain plus the report query, which is what a hover after an edit re-checks). Instantiations per merge, PostgreSQL / SQLite: #246 +1.5k / +1.7k, #241 +1.2k / +1.2k, #245 +1.3k / +1.3k, #253 +7.3k / +15.3k (the name marks of SQLite's fallback keywords), #250 +2.4k / +2.6k, #251 +1.1k / +1.1k, #252 +2.8k / +2.9k, #258 −1.2k / −0.8k, #267 −21.2k / −21.2k; the rest under 0.5k. In total 1,790,780 → 1,786,892 (−0.2%) and 1,923,654 → 1,928,416 (+0.25%). Check time moved only within the noise of a loaded machine (best of 5: 1.22–1.56 s on any merge, both ends included).
- **Hover, interleaved.** `bench:editor --check --runs 3`, three A/B rounds of 0cc80a8 and 22d49d2 in two worktrees, no checkout between runs: TS 7 hover after an edit 994 / 1095 / 1240 ms against 938 / 877 / 811 ms (PostgreSQL), 1087 / 1037 / 1030 against 1044 / 1255 / 1102 ms (SQLite); TS 6 tsserver 2414–3200 against 2231–3994 ms. No merge of the range made the hover slower; the 863 → 1165 ms of the issue are two single runs taken at different times on a machine whose load (other agents' heavy commands, thermal guard) moves the numbers by ±20–30%.
- **Not changed.** Nothing to undo. The one avoidable cost found, #253 routing the marked words through `ReadPlainWord` in a PostgreSQL chain too (PostgreSQL marks no word), is about 7k instantiations (0.4%), below what the hover can show; left for a lexer change that touches that code anyway.
- **Measuring rule.** Compare editor latency only with interleaved A/B runs (two worktrees, alternate runs, same load), and compare cost first by `--singleThreaded` instantiations on the report-only program, which are deterministic; one `bench:editor` run per version is not evidence of a regression.

## 2026-12-02 Type-check speed against TypeSQL: where the gap is, numbers table written out (#267, track A; part; TLVL-4)

- **Investigation.** The full write-up is `reports/perf-vs-typesql.md` (lead's reports directory, not in this repository); the bench is xata's 15-table schema with 43 queries and 5 mistakes. Reproduced on TS 7.1.0-beta: check 0.31 s against 0.21 s, hover after an edit 120–130 ms against 75–85 ms.
- **Where the gap is (one checker, TS 7.1).** Schema chain 248k instantiations / 117 ms against 143k / 65 ms; the 48 queries about 430k / 190 ms against 335k / 145 ms. A hover after an edit re-runs the whole chain and one query, so the hover gap is the chain gap. A per-alias profile (TypeScript 6 with a counter and a self-time clock in `instantiateTypeWithAlias`) gives the lexer 31% of dbtyper's instantiations and 23% of its time (208k / 359 ms; TypeSQL's lexer 82k / 135 ms on the same SQL): a third of the whole gap.
- **Why TypeSQL is cheaper** (MIT, read at c6993f5). (1) It lexes the text once into a token tuple and the parser walks it by index (`T[I]`, `Next<I>` from a written-out table: [engine/tokens.ts](https://github.com/ismailkarsli/TypeSQL/blob/main/packages/core/src/engine/tokens.ts), [engine/next.ts](https://github.com/ismailkarsli/TypeSQL/blob/main/packages/core/src/engine/next.ts)); the lexer first cuts the text at line ends, commas and spaces and lexes each piece through one alias, so the same word or line in another statement is a cache hit ([postgres/engine/lexer/lex.ts](https://github.com/ismailkarsli/TypeSQL/blob/main/packages/core/src/postgres/engine/lexer/lex.ts)). dbtyper reads each token from the rest of the text, which is a different type argument at every position. (2) Parsing gives an AST without the schema, and parameters are typed from that AST in one walk ([postgres/engine/infer.ts](https://github.com/ismailkarsli/TypeSQL/blob/main/packages/core/src/postgres/engine/infer.ts)); dbtyper resolves while it parses and parses again per probe round. (3) A string-pattern fast path for a plain `SELECT … FROM` ([postgres/engine/parser/fast.ts](https://github.com/ismailkarsli/TypeSQL/blob/main/packages/core/src/postgres/engine/parser/fast.ts)).
- **Done here, no behaviour change.** `Numbers` (0..199, behind `Inc` / `Dec`) was counted by the recursive `Counting<200>`, which spreads a longer tuple at each step: about 21,900 instantiations before the first statement of every program (and once per checker in TS 7). It is now written out in `src/core/numbers-table.ts` (`test/infra/numbers-table.test.ts` checks the rows). Prior art: ts-toolbelt's number utilities are pre-computed tables for the same reason ([docs](https://tessl.io/registry/tessl/npm-ts-toolbelt/files/docs/number.md)), [TypeScript#15794](https://github.com/microsoft/TypeScript/issues/15794) (a stored +1 table as the cheap way to iterate), TypeSQL's `NextTable`.
- **Result** (interleaved runs, TS 7.1, one checker): schema chain 248,164 → 226,248 instantiations, check 124 → 112 ms median (113 → 100 best); whole bench 678,774 → 657,061; hover after an edit 119 → 108 ms (best of 4×30 rounds; medians 126–152 → 117–128). `bench:query` is unchanged (a one-off cost is not a per-query cost). tsconfig.test.json (TS 7.0.2, several checkers): 21,959,473 → 21,895,313 with the new test file.
- **A measuring trap.** TS 7 checks with several checkers, each of which builds the schema again when its files need it, and which files share a checker changes with the file list: the same bench read 677k or 938k instantiations before and after three merges that added only catalog rows. Compare instantiation counts with `--singleThreaded` (the per-checker duplication is by design, [typescript-go#4741](https://github.com/microsoft/typescript-go/pull/4741)).
- **Not done (ranked in the report).** Schema as a declaration file (#219's option; measured here: hover 25 ms, check 0.24 s; a product choice); a token tuple with an index instead of the lazy text reader (est. −15…20% of every statement, a parser-wide change); parameters in one pass from the AST; kind tables in place of the long `Ast extends {kind}` ladders (`AstContainsAggregateCall`).

## 2026-12-02 JOIN … USING with a mixed-case column (#254, track A; bug; CORE-9, SQLT-27)

- **Cause.** The `USING (…)` list was read by the CTE column-list parser, which keeps a SQLite name as written (SQLT-67: a CTE column is an output name), so `using (noteId)` looked for the key `noteId` while SQLite keys columns in lower case (Trilium).
- **Fix.** `ParseCteColumnNames` takes `Written` (default true); the USING list passes false and gets the name as a column reference reads it: folded in SQLite (`noteId`, `NOTEID`, `"noteId"` all match), in PostgreSQL an unquoted name folded and a quoted one kept. The 3411 message now shows that key.
- **Cost.** `tsc -p tsconfig.test.json --extendedDiagnostics`: 21,367,992 before; 21,368,661 after without the new test file; 21,411,631 with it.

## 2026-12-02 PostgreSQL assignment coercions into text and enum (#243, track A; bug; DML-16, DML-9, PGT-14, CORE-16)

- **Cause.** INSERT VALUES, INSERT … SELECT, UPDATE SET and DEFAULT used the `=` class rules only, so `gen_random_uuid()` or `now()` into a text column (Prisma / drizzle text ids, lemmy) was 2507 / 2508, and `INSERT … SELECT 'x'` into an enum column was 2508 while `VALUES ('x')` passed (the SELECT result kept no AST for the label check).
- **Rule.** One `AssignmentFits` (parser-validate-mutation-value.ts) for all four: the class rules, plus a value of a class in the new dialect fact `textAssignable` into a text column. PostgreSQL lists uuid, date/time and enum (its I/O conversion to a string type is an assignment cast); numbers and booleans into text stay errors, because Check DML-9 (`set id = 1` into text → 2507) and the DML-16 tests require it. SQLite lists none (SQLT-43). SPEC-Q DML-16 (options on #243; took the narrowed A; C = follow PostgreSQL fully and change Check DML-9).
- **Enum literal in INSERT … SELECT.** A positional select (INSERT … SELECT, a later set-operation arm) records its string literal items by output name as `literal_asts`; the INSERT check passes that AST to `EnumAssignmentCheck` and the class rule, so a label passes and a non-label is 2511 as in VALUES. A missing literal is `null`, not `never` (a `never` AST makes the enum check vanish).
- **Tests changed.** core-16-default-mismatch-now / -uuid now use an integer column (into text they are accepted).
- **Cost.** `tsc -p tsconfig.test.json --extendedDiagnostics`: 21,181,340 before; 21,188,356 after without the new test file (+0.03%); 21,282,111 with it.

## 2026-12-02 jsonb concatenation and deletion (#242, track A; bug; PGT-24)

- **Cause.** `||` knew text and arrays only (2800) and `-` numbers and date/time only (2501), so `metadata || jsonb_build_object(…)` and `data - 'k'` (river, harbor, dokploy) failed.
- **Fix** (src/parser/resolve-operators-jsonb.ts). `jsonb || jsonb` is jsonb; an untyped string literal on the other side counts as jsonb (PostgreSQL resolves `data || '{"b":2}'` to `jsonb || jsonb`); `jsonb || <text column>` stays text (EXPR-Q6, PostgreSQL's `anynonarray || text`). `jsonb - text | integer | text[]` is jsonb. Both are nullable if either operand is. `json` (not jsonb) has neither operator, as in PostgreSQL. The rules key on the operand type `jsonb`, which exists only in PostgreSQL chains, so no dialect fact is needed. SPEC-Q PGT-24 (options on #242; took A).
- **Cost.** `tsc -p tsconfig.test.json --extendedDiagnostics`: 21,139,423 before; 21,139,550 after without the new test file; 21,180,578 with it.

## 2026-12-02 An empty ARRAY[] under a cast to an array type (#240, track A; bug; FN-16)

- **Cause.** FN-16 makes an empty `ARRAY[]` error 3000; the cast around it was resolved after its operand, so `ARRAY[]::text[]` (Prisma's `String[] @default([])`, drizzle-kit's `.default([])`) was 3000 too, although PostgreSQL takes the element type from the cast.
- **Fix.** `pg_cast` and `sql_cast` share one resolver, `ResolveCastAst` (resolve-cast.ts); its `CastOperandType` gives an empty `array_ctor` under a cast to `T[]` the operand type `unknown[]`, and the ordinary array cast rule makes it `T[]`. A bare `ARRAY[]` and `ARRAY[]::text` stay 3000. Column DEFAULTs and ADD COLUMN go through the same resolver. SPEC-Q FN-16 (options on #240; took A: a cast to an array type gives that type).
- **Cost.** `tsc -p tsconfig.test.json --extendedDiagnostics`: 21,036,552 before; 21,041,821 after without the new test file (+0.03%); 21,075,012 with it.

## 2026-12-02 A later set-operation arm needs no aliases (#248, track A; bug; CORE-8, SEL-7)

- **Cause.** Every arm of `UNION` / `INTERSECT` / `EXCEPT` was named like a standalone SELECT, so an unaliased expression in a later arm (`… union all select id, null::int from t`, emitted by lemmy's `CREATE TABLE … AS SELECT … UNION ALL …`) was 3402, although the output names come from the first arm only (CORE-8) and PostgreSQL and SQLite accept it.
- **Fix.** `ParseSetOperationRightArm` (parse-select-set-op.ts) parses a later arm with `positionalSelect`, the mode `INSERT … SELECT` already uses (#166): unnamed items get positional names, there is no duplicate-name check, and `MergeSetOperation` matches columns by position as before. The recursive arm of a recursive CTE goes through the same path. The positional path now also keeps a CREATE VIEW arm's `user_types` (`WithViewUserTypes`), so #210's CASCADE through a later arm is unchanged.
- **Cost.** `tsc -p tsconfig.test.json --extendedDiagnostics`: 20,943,021 before; 20,955,047 after without the new test file (+0.06%); 21,036,789 with it.

## 2026-12-02 Dynamic-query spec analyze fixes (#236, track A; SEL-38, PARAM-20, PARAM-25, SEL-41, EXPR-31; dbtyper-spec#31 @ 4639215, #19 @ dcaf382)

- SEL-42 was removed as a duplicate of SEL-38 (paging parameters) and PARAM-25 (the coalesce default): tests, docs and the test file name (`sel-41-expr-31-...`) are retagged, no behaviour change.
- PARAM-20 casts in every parameter style (`$n`, `?NNN`, `@x`) already worked through `NullTestedParam`; tests added for `cast($1 as integer)`, `cast(?1 as integer)`, `cast(@min as integer)` and the plain `@min`.
- SEL-41 runtime rows are now (1,'a'), (2,'c'), (3,'b'): `sort: name` gives ids 1,3,2, `sort: id` 3,2,1; `dir` asc 1,3,2, desc 2,3,1.

## 2026-12-01 Dynamic-query idioms typed (#221, track A; PARAM-20…PARAM-25, SEL-38, SEL-41, EXPR-31; design dbtyper-spec#31 @ 7f8c4be)

- **Where.** The new rules live in `src/parser/resolve-expression-dynamic.ts`; the hooks are one line each: `ParamProbeAt` (strip literals, coalesce), `ProbeFromPeers` (column), the simple and searched CASE resolvers, `ArrayParamProbe` (`:a = ANY(:ids)` is now CORE-7, not 3001), the IN-subquery parser, the ORDER BY term parser (2514). New codes 2512 `PARAMETER_TAKES_ONE_VALUE_NOT_ARRAY`, 2513 `INCOMPATIBLE_TYPES_IN_CASE_WHEN_VALUE`, 2514 `PARAMETER_IN_ORDER_BY` (spec); the 2512 hint is the dialect row `listParamHint`.
- **PARAM-20 casts.** `NullTestedParam` sees through `::t` / `CAST(… AS t)` to the parameter and makes its own bound type nullable.
- **PARAM-25.** `coalesce` / `ifnull` whose first argument (also under a cast) is a parameter bound non-null and a later non-parameter argument resolves non-null: one more round binds the parameter nullable. `title = coalesce(:a, :b)` (all arguments parameters of a peer-typed call) binds them all to the other operand's type.
- **PARAM-24 literal unions.** A bound type `{ type; arg: { literals: U }; nullable }` (`SqlTypeShapeToTs` maps it to `U`). A simple CASE over a parameter binds the union of all its WHEN literals at once; a searched WHEN is walked (AND / OR / NOT) and each `:p = literal` binds or widens the union (one round per new literal) and is then replaced by TRUE before the WHEN is resolved, so the plain comparison rules never see it. Any other comparison or function argument over a literal-bound parameter rebinds it to the plain type (`StripLiteralOperands`). Not stripped (taken as CASE-only today): INSERT/UPDATE values, LIMIT, a cast of a literal-bound parameter elsewhere.
- **Literal values reach the check.** `query` / `stream` take a second type parameter `V extends string | number | bigint | boolean | null | undefined` and constrain the values as `Record<string, V | object>`, so TypeScript keeps `{ sort: "name" }` literal instead of widening to `string` (a primitive in the constraint keeps literal inference; `const` type parameters were tried first and made JSON values readonly, which broke PGT-17). See [TypeScript#10898 / PR #11126](https://github.com/microsoft/TypeScript/pull/11126).
- **PARAM-23 column.** The column a parameter was compared with is not kept on the ordinary parameter types: shapes that differ per column made the probe rounds of different queries share less (+1.2M instantiations on the test config). The 2512 error runs a second derivation with tracking probes (`DeriveParamColumn`, `IsTrackedProbe`) only on that error path.
- **PostgreSQL run time.** A bare `$1 IS NULL` before the typed position is a PostgreSQL error ("could not determine data type of parameter $1", [pgsql-bugs #17166](https://postgresql.org/message-id/17166-c3dd634fbf6f044d%40postgresql.org); the fix is a cast, [Tom Lane](https://www.postgresql.org/message-id/20457.1522247450%40sss.pgh.pa.us)). dbtyper sends the SQL unchanged, so the real-PostgreSQL runtime test (test/runtime/dynamic-queries-221.test.ts, opt-in `DBTYPER_PG_URL`; run against postgres:16) uses the cast form for PARAM-20 and the optional PARAM-21 list; SPEC-Q PARAM-20 sent. docs/DYNAMIC-QUERIES.md says to write the cast.
- **Cost** (TS 7.0.2, `tsc -p tsconfig.test.json --extendedDiagnostics`): 24,711,161 before; 25,398,313 after on the same test files (+2.8%); 28.9M with the two new test-d files.

## 2026-12-01 Narrowing by IS NOT NULL and column = column (#220, track A; CORE-24…CORE-29; design dbtyper-spec#30, spec issue #28)

- **Research.** Users of SQL-to-type tools ask for exactly this: SafeQL first typed such columns optimistically and later marked a column non-null only when the query has an `IS NOT NULL` check ([SafeQL releases](https://github.com/ts-safeql/safeql/releases?page=6)); sqlc users fall back to `sqlc.narg`/casts because its inference ignores predicates ([sqlc 2026 roadmap](https://github.com/sqlc-dev/sqlc/discussions/4204)); pg_describe documents that predicates are not consulted ([pg_describe nullability](https://pgxn.org/dist/pg_describe/docs/nullability.html)). The spec keeps it syntactic (top-level conjuncts, no planner), which is what is built.
- **Targets.** `NarrowTargets` (src/parser/narrow-not-null.ts) walks only the `AND` spine of the condition AST (parentheses leave no node) and returns the parts of `c IS NOT NULL` operands and of both sides of `a = b` between columns; `never` when there are none, the one cheap test every caller makes. `ParseWhereExpression` gives them with its new `Narrow` flag as `{ reads, targets }` in the second slot (the monad check wants every branch to be a 2-tuple); `ReadsOf` / `TargetsOf` read it. `NarrowPairs` turns targets into `{ k: scope key, c: column }` the way the resolver finds them (`NearestScopeKeysWithColumn` for a bare name), keeping only FROM items of this query level (no CTE definitions, no `outerDepth` entries: CORE-27).
- **SELECT WHERE.** The select list is resolved before WHERE is parsed (the old order, kept so error priority does not change). When the WHERE has targets, `NarrowSelect` resolves the list again over the narrowed FROM items and replaces only `returning`; a query without targets does no extra work. HAVING after GROUP BY passes its targets in the group meta (`having_targets`); only pairs that are also GROUP BY key columns narrow (`HavingKeyTargets`), then the list is resolved once more. The rest of the clauses (GROUP BY checks, ORDER BY, subqueries in them) keep the unnarrowed scope: an outer WHERE never narrows inside a subquery.
- **Joins.** An inner join's ON adds its pairs to a `Narrowed` union threaded through `ParseJoinChain`; a RIGHT or FULL join drops them (every earlier item becomes nullable again, SEL-18), LEFT keeps them; the chain applies them once at its end. Narrowing the scope at every ON made #105's 130-join statement TS2589. An inner `JOIN … USING` / `NATURAL JOIN` makes the merged column non-null (`UsingColumnNullable`); the hidden right-hand copy (`t2.c`) is left as it was. The join kind and USING rules moved to parse-select-join-using.ts (400-line limit).
- **UPDATE / DELETE.** The WHERE narrows the scope RETURNING reads (also `UPDATE … FROM`, `DELETE … USING`); for UPDATE, columns of the target table (by schema and table, so a self-join FROM item too) that SET assigns are excluded. The narrowed scope is also the one SET expressions are checked in, which matches the engines (SET runs on rows that passed WHERE). INSERT is not touched: the SELECT of `INSERT … SELECT` narrows its own output only.
- **`schema.table.column`.** It used to read the catalog column; it now reads the unaliased FROM item's column when one is in scope (`ScopeColumn3`, resolve-column-ref.ts), so it is narrowed and an outer join's optional side is nullable through it too (it was a SEL-18 gap).
- **Old tests.** Seven integration tests pinned the CORE-Q2 "for now A" non-narrowing; their expected types now follow CORE-24/28/29.
- **Cost.** `typecheck:test` 24,711,713 (before) -> 24,909,633 without the new test file (+0.8%), 28,502,197 with it; stress halves 51,041,086 -> 51,948,153 (+1.8%) and 50,808,189 -> 52,631,029 (+3.6%, mostly #105's 130 `on jN.a = t1.a` joins, which now narrow).

## 2026-11-20 Inline OVER (...) columns are resolved (#216, track A; bug)

- **Fix.** `ResolveExpressionAST` (resolve-expression.ts), for a `window_function`, resolves the call and then the columns of its `over` (`WindowSpecResolveError`, resolve-function.ts: PARTITION BY, ORDER BY terms, frame offsets) against the same scope; `select row_number() over (partition by ghost) from t` is 2300 in both dialects, also in ORDER BY and for `OVER (w partition by ghost)`. The spec comes from the one `ParseWindowSpec`; no second parse. The error has no "in WINDOW clause" suffix (WINDOW definitions keep theirs). `OVER w` has no lists, so it costs nothing.
- **Cost.** `typecheck:test` 23,639,867 (before) -> 23,783,532 with the new test file test/dialects/fn-30-inline-over-columns-216.test-d.ts (+0.6%).

## 2026-11-20 Named windows and their CASCADE case (#214, track A; FN-30…FN-35, TYPE-18; design dbtyper-spec#25/#26)

- **One window-spec parser.** `ParseWindowSpec` (parse-function-call.ts) reads the content of `OVER (…)` and of `WINDOW w AS (…)`: an optional window name, `PARTITION BY`, `ORDER BY`, a frame. The AST (`WindowSpecAst`) keeps `ref`, `bare` (`OVER w`), the lists and the frame's offset expressions; the frame is now parsed (`ROWS|RANGE|GROUPS`, one bound or `BETWEEN … AND …`, bounds `UNBOUNDED PRECEDING|FOLLOWING`, `CURRENT ROW`, `<expr> PRECEDING|FOLLOWING`) instead of skipped to `)`, so its offsets are reads (FN-35). `EXCLUDE …` after a frame is still stepped over. A malformed frame is 4601. The resolver still ignores `over` (FN-31: typing unchanged).
- **The WINDOW clause** (parse-select-window.ts) is read after HAVING (`SelectAfterWhereAndGroupHaving`); per name it keeps only `{ p, o, f }` (has PARTITION BY / ORDER BY / frame), which is all FN-33 needs. Definition columns resolve against the FROM items (2300 "… in WINDOW clause"). One helper (`WindowFlagsOf`) checks a reference for both definitions and OVER clauses (4604, 4606, 4607, 4608). `WINDOW` is a reserved word now (lexer `ServiceWords`; a FROM item and a select without FROM may end at it). A missing window name is 4101 (EXPECTED_NAME).
- **Uses.** The select list is parsed before the WINDOW clause, so its OVER clauses are checked once the clause is read: `WindowUsesError` walks the items' ASTs (not subqueries: each SELECT checks its own, so an outer window is 4604 inside a subquery). The walk runs only when the items are not assignable to `WindowFree`, a type of ASTs without a named OVER: plain queries pay a relation check, not a walk (the walk alone was +3% instantiations on the test suite). ORDER BY terms are checked as they are read (`Wins` threads through the ORDER BY parser). An ORDER BY term that uses a window of a WINDOW clause written after it gives 4604, not 4609 (the term is read first).
- **PostgreSQL copy rule.** Dialect fact `copyFramedWindow` (SQLite true, PostgreSQL false): PostgreSQL refuses every parenthesised reference to a framed window (`OVER (w)`, `OVER (w ORDER BY …)`, `w2 AS (w)`) with 4608, as `transformWindowDefinitions` does; the spec names `OVER (w)`, the other forms follow the engine.
- **Grouped selects.** A window call in a grouped select is validated like a function call (its arguments; an aggregate argument counts as inside an aggregate); before, every window call in a grouped PostgreSQL select was 3403. Its PARTITION BY / ORDER BY and the WINDOW definitions are not checked against GROUP BY.
- **TYPE-18 for enums.** A view's `user_types` now also holds the enums it reads outside its output columns (`ColumnEnumType`), and `DROP TYPE … CASCADE` of an enum drops such views (`TypeColumnNames`); before, only a view selecting the enum column went (FN-35's Check uses an enum).
- **Not done.** Column references in an inline OVER clause were not resolved yet (fixed in #216).
- **Cost.** `typecheck:test` 22,912,829 (before) -> 22,992,968 without the new test file (+0.35%), 23,640,167 with it.

## 2026-11-20 A CTE is visible in every subquery of its WITH … SELECT (#211, track A; bug, not spec-derived)

- **Cause.** The scope of WHERE / HAVING / EXISTS of a SELECT is the FROM items plus the outer levels; the statement's own CTE definitions (`CteBase`) were left out, so a subquery there found no CTE (2200). The select list already had them.
- **Fix.** One place, `ParseSelectAfterDistinct` (parse-select.ts): the merged scope that becomes the `OuterScope` of subqueries is built from `CteDefsOnly<CteBase>` too, the path #206 item 3 made for DML. The definitions stay visible by name only (an unqualified column never resolves to one). Tests: test/full/cte-visible-in-subqueries-211.test-d.ts (IN, EXISTS, select list, HAVING, both dialects), test/full/dml-21-cte-bare-column-211.test-d.ts (DML-21 Check: a bare CTE column in UPDATE / DELETE / INSERT is 2300, both dialects).
- **Cost.** `typecheck:test` 22,171,293 (new tests failing, before) -> 22,254,380 (after, passing).

## 2026-11-20 PostgreSQL DDL gaps: CASCADE views beyond the select list, DROP TABLE of a referenced table, schema-wide constraint names (#210, track A; TYPE-18, PGT-22, SCHEMA-32, PGT-40)

- **Views (item 1).** In a CREATE VIEW (`pendingView`) the clause parsers hand the user types they read back in the slot where they returned `null` (`ViewReads`, parse-select-resolve.ts; no error, so callers that ignore it are untouched): WHERE (`ParseWhereExpression`), HAVING, and GROUP BY (read from `group_key_asts`) are added to the select's `user_types` by `AddViewReads`; a JOIN ... ON condition keeps them in a hidden scope entry `__view_reads__` (schema `__cte__`, so `FromItemsOnly` does not see it) that `AddJoinReads` reads after the FROM; a set operation's merged result keeps the `user_types` of both arms (`ArmUserTypes`). ORDER BY (each term, via `ParseOrderByTermExpr`) and DISTINCT ON (`DistinctOnError`) return their reads the same way (#212). A window call's OVER (...) in ORDER BY is read through the same path (#213). Not done: named windows (`WINDOW w AS ...`) are not parsed at all yet (spec "Not yet"), so a CASCADE through one is moot.
- **DROP TABLE (item 2, SCHEMA-32).** The new error 3214 TABLE_IS_REFERENCED_BY_A_FOREIGN_KEY ("Table ... is referenced by the foreign key ...; drop the constraint first or use CASCADE (SCHEMA-32)") when another table's FOREIGN KEY references the table; `RESTRICT` and `IF EXISTS` do not hide it; CASCADE drops those constraints (`JsqlDbDropReferencingConstraints`). A self-reference and the constraints of the other tables of the same `DROP TABLE a, b` list do not count. Dialect fact `dropReferencedColumn` ("keep" in SQLite: no error).
- **Constraint names (item 3, PGT-40).** The names a default name must avoid are those of every table of the schema (`JsqlSchemaConstraintNames`) plus the names seen so far in the CREATE TABLE. Primary key names (`<table>_pkey`) are not in that set.
- **Cost.** `typecheck:test` against 8112487: 21,388,365 -> 21,514,377 without the new test file (+0.6%), 21,800,311 with it.

## 2026-11-20 Review #179 remainder: CASCADE views and foreign keys, every constraint by name (track A; #209, #207 items 1, 2, 4)

- **Default constraint names (item 4c).** A constraint without `CONSTRAINT name` is tracked under the name PostgreSQL gives it (src/core/jsql-constraint-names.ts, `DefaultConstraintName`): `<table>_<columns>_key` (UNIQUE), `_fkey` (FOREIGN KEY), `<table>_<column>_check` for a CHECK whose expression names one column of the table, else `<table>_check`; joined with `_`, cut to 63 characters the way `makeObjectName` does (the longer part first), numbered `…_key1`, `…_key2` when the table already has the name. Recorded where named ones are: CREATE TABLE through the pending state, ALTER TABLE … ADD UNIQUE | FOREIGN KEY | CHECK and ADD COLUMN … UNIQUE on the table. Dialect fact `defaultConstraintNames` (PostgreSQL only; SQLite tables keep no constraints). `ON CONFLICT ON CONSTRAINT` now matches the table's names and its primary key's name exactly: the old pattern `<table>_pkey | <table>_%_key` accepted names no constraint had. Not modelled: PostgreSQL picks names unique in the whole schema (a clash with another table's constraint), the removal of a UNIQUE identical to another one, multibyte characters in the 63-byte limit, NOT NULL constraint names (PostgreSQL 18).
- **Inline `CONSTRAINT n PRIMARY KEY` (item 4a)** keeps `n` as the primary key's name, in CREATE TABLE and ADD COLUMN. A column constraint after `CONSTRAINT n` is dispatched by `ColumnNamedConstraint`, which tells UNIQUE / CHECK / REFERENCES that they are named (no default name).
- **Foreign keys of other tables (item 2).** `constraints` is `{ names, columns, refs }`; `refs` maps a FOREIGN KEY to the columns it references, `schema.table.column` (`ParseReferences` returns them: the list, or the target's primary key; none for a self-reference without a list). DROP COLUMN of a referenced column is the new error 3213 COLUMN_IS_REFERENCED_BY_A_FOREIGN_KEY without CASCADE and drops the constraints with it (`JsqlDbDropReferencingConstraints`); a constraint of the same table that involves the dropped column goes anyway and does not count. TYPE-18 CASCADE drops the foreign keys to the columns it drops. RENAME COLUMN and RENAME TO rewrite the refs (`JsqlDbRenameRefs`). Dialect fact `dropReferencedColumn` ("cascade" / "keep": SQLite drops the column and leaves the reference). Not done: DROP TABLE of a referenced table (PostgreSQL needs CASCADE there too), views over a dropped column (PostgreSQL needs CASCADE for those as well).
- **Views over a domain or composite type (item 1).** The SELECT of a CREATE VIEW is parsed with the flag `pendingView`; only then `ResolveSelectListFrom` collects the user types the select list reads (`WithViewUserTypes`): a column reference anywhere in an item's expression (`user_types` of its table), any column of a view, CTE or subquery that has one, `*` / `alias.*`, a scalar subquery's own. The view keeps them as `user_types` keyed by the type, so `TypeColumnNames` finds it and CASCADE drops it as a whole. A view that names the column only in WHERE / JOIN / GROUP BY, or only in the second arm of a set operation, is not found.
- **ALTER COLUMN … TYPE (item 4b)** reads the type with its declared name and sets or clears the column's `user_types` entry (`JsqlDbChangeUserType`).
- **Cost.** `typecheck:test` against main-track ce94f51: 20,870,177 -> 20,935,414 without the three new test files (+0.3%), 21,388,591 with them.

## 2026-11-20 Roles of JSON function arguments as parameter types (#206 item 4, track A; SQLT-75)

- **Data, not conditions.** The `params` column of the JSON rows of `SqliteFunctions` holds the roles: `text` for a JSON text, path or label, the new type name `json_arg` for a value. A repeating position (the 2nd, 4th, … of `json_set`) is a `{ head; cycle }` entry; `RowArgType` (function-catalog.ts) reads it with `CycleArgType`, so no resolver knows a function name.
- **`json_arg`** is a type name of the SQLite type map and its parameter map (`number | bigint | string | null`: any value but a blob and a boolean, so `Uint8Array` / `boolean` are 2509 by the existing check). It is NOT a nullable shape: a nullable argument would make the result of `json_array(:a)` nullable (nulls `args`), and the results must stay those of SQLT-49; `null` lives in the parameter map instead.
- **Cost.** `typecheck:test` 17,795,738 -> 18,424,730 including the new test file (test/sqlite/sqlt-75-json-param-roles.test-d.ts).

## 2026-11-20 A chain's schema type keeps no earlier state (#192, track A; bug)

- **Cause.** TypeScript stops at instantiation depth 100 (raw TS2589). Every schema change went through `ReplaceProp`, a mapped type over `Omit<T, K> & Record<K, V>`: a mapped type keeps the type it maps in its mapper, so each state pointed at the one before, and each time the state was instantiated (any statement that reads a table) TypeScript walked all earlier states, about 3 levels per change. `ForceProps` resolved the property types but not that walk. A chain broke after 20-30 schema changes, counted over the whole chain, not per apply; mixed-case SQLite columns (`Omit<Db, "pendingSpelled"> & …`, the `spelled` intersection) cost more levels each.
- **Fix.** `ReplaceProp` / `OmitProp` (src/core/type-utils.ts) rebuild the object from its `[key, value]` pairs (`{ [X in Pairs as X[0]]: X[1] }`), which holds the pairs only. Three more things keep a previous state alive and are avoided: alias arguments (a result that is an alias instantiation `A<T>` keeps `T`: the pairs are computed inline, not in an alias), an object type written inside a conditional type (it keeps every type parameter its text names and every `infer` in scope: `{ names: … }`, `{ kind: "domain"; … }`, the nullability shape and the user-type lookup result are now aliases of their parts, `JsqlConstraints`, `JsqlDomainType`, `SqlTypeOf`, `FoundUserType`), and `Db & { … }` / `Omit<Db, …>` on the state (`JsqlDbSetProp`, `JsqlDbOmitProps`). `WithoutName` (DROP COLUMN) is tail-recursive: its depth grew with the column's position.
- **Rule.** The schema state is changed with `ReplaceProp` / `OmitProp` only, and its objects are built by aliases whose parameters are the parts of the object. `test/stress/chain-repeated-ddl-*` repeats every schema-changing statement kind 40 times: a kind that breaks the rule ends in TS2589 there.
- **No limit left.** The depth of a chain is now the same at 10 and at 200 applies (26 levels on the 60-table chain, measured with an instrumented compiler), so no LIM error was added.
- **Cost** (instantiations, TS 7.0.2, against main-track 3c3ed81; TS 6.0.3 passes the same configs). Chain over 60 tables (`node scripts/gen-chain-stress.ts N file`) at 10 / 20 / 50 / 100 / 200 applies: before TS2589 at every length; after 1.69M / 1.80M / 2.12M / 2.76M / 3.78M, about 11k per apply at every length. `typecheck:test` 21,353,374 -> 19,631,168 (-8%). `typecheck:stress` 70,199,512 -> 86,696,567 with the five new stress files (about 17M of it). The Signal proof chain (#148, 214 applies, local) has no TS2589 left: 4.8M instantiations for the whole chain.

## 2026-11-20 SQLite NUMERIC affinity in UNION and CASE; quoted name in INSERT column list (#205, track A; not spec-derived, spec PR #19; CORE-21, SQLT-56, SQLT-68)

- **One helper, `AffinityCommonType`** (src/core/comparison-classes.ts): when one of two branch types has the comparison class "affinity" (the `comparisonClasses` fact) and the other is text, a number or affinity, the common type is the affinity one (SQLite NUMERIC is `number | string`, plus `bigint` in big-integer mode); otherwise `never` and the old rule applies. `[keyof Classes] extends [never]` returns at once for PostgreSQL. Used by set-operation columns (`MergeSetOperation` takes `ComparisonClassesOf<Db>` as a last parameter, both callers pass it; the class check of the columns uses it too, so NUMERIC with TEXT is no longer 3409) and by `MergeCaseThenAccum` (CASE, searched and simple; the result is the affinity branch's type whichever branch comes first, nullable as before). NUMERIC with INTEGER or REAL in a set operation is the NUMERIC type now (`number | string`; it was the wider numeric type). TEXT with INTEGER stays an error in both (SQLT-56).
- **Array element unification.** Nothing to change: SQLite has no arrays (`ARRAY[…]` is 1900, SQLT-53), so the PostgreSQL rule is the only one.
- **INSERT column list (SQLT-68).** `ParseInsertColumnNameList` reads each name with `ColumnNameToken` (the CREATE TABLE reader of #195, fact `stringColumnNames`), so `insert into t ('order', "name")` names the columns; PostgreSQL still rejects a string there (1206-style EXPECTED_COLUMN_NAME).
- **Cost.** `typecheck:test` (TS 7) 21,003,065 on main-track before, 20,786,117 after, with the new test file (the facts reach the merges as one small object, so the cache is shared as in #195).

## 2026-11-20 Grouped select-list cost linear (#208, track A; not spec-derived; #179 item 2 for GROUP BY / HAVING)

- **Change.** The loops of the grouped rules read `Items[Before["length"]]` with a counter and give the item to a helper alias, as #179 item 2 did: `ValidateGroupedSelectItemsAgainstKeys` (+ `GroupedSelectItemOutcome`), `GroupKeysWithPositionsResolved` (was non-tail recursive, so deep) with `SelectItemAstAtPosition` (SEL-28), and `AliasItemAst` (parse-select-group-by.ts). The two lookups that ran for every select item over every key (`GroupKeySetContainsColParts`, `AstEqualsGroupKey`) are membership tests in the union of the keys (`GroupKeyColParts`, `Keys[number]`): the keys are parsed trees, so a tree assignable to a key is that key; the SEL-27 key (column parts a union) is the only wider one and a column of it is valid either way. Same results and errors.
- **Result (probe `select c1..cN from t group by c1..cN`, 320-column table, net of the empty probe).** PostgreSQL N = 40 / 80 / 160 / 320: 0.38M / false 3403 and TS2589 from 80 on (instantiation depth) -> 0.30M / 0.60M / 1.22M / 2.47M, and the same with `count(*)` and HAVING. SQLite (no GROUP BY rule, SQLT-28) 0.34M / 0.70M / 1.41M / 2.85M, unchanged (it was already linear). `test/stress/grouped-select-320-items.test-d.ts` pins the row type of 320 grouped columns, an aggregate with HAVING (both dialects) and 3403 for an ungrouped 320th column.
- **Cost.** `typecheck:test` 20,720,989 -> 19,846,194 instantiations (-4.2%) against main-track 9961716.

## 2026-11-20 Select-list cost linear (#179 item 2, track A; not spec-derived)

- **Cause.** Every loop over the select items split the item tuple per step (`[infer H, ...infer R]`). Splitting or growing a tuple costs about one instantiation per element, so a loop over N items was N^2/2 (3.76M instantiations at 320 items, only partly cured by the entries union of batch 2). A conditional type that infers from an item inside the loop (`H extends { kind: "expr"; ast: infer Ast }` in the loop alias itself) costs a few hundred more per item and step; with the item handed to a helper alias as a type argument it costs nothing extra (measured on the real parser output, with a probe of 80 / 160 / 320 items).
- **Change.** `ResolveSelectListAcc`, `SelectItemNames` (parse-select-resolve.ts), `RawSelectItemsHaveAggregateCall` (parse-select-grouped-aggregate.ts) and `FirstDuplicateName` (set-operation-types.ts) read `Items[Before["length"]]` with a counter and give the item to a helper alias (`ResolveItem`, `ItemNames`, `RawSelectItemHasAggregateCall`); the helper that continues the list is the one that sees the item. The helpers take only what they read (`Single`, the positional name) so they stay shared between statements. The positional name of `INSERT ... SELECT` counts the items before it, not after it (internal; never visible). The grouped rules of GROUP BY / HAVING (parse-select-grouped.ts, parse-select-group-by.ts) still split the tuple: they run only for grouped queries.
- **Result (probe `select c1, ..., cN from t` over a 320-column table, net of the empty probe).** PostgreSQL N = 40 / 80 / 160 / 320: 0.29M / 0.67M / 1.64M / 4.49M -> 0.26M / 0.52M / 1.06M / 2.15M; SQLite 0.33M / 0.73M / 1.72M / 4.44M -> 0.30M / 0.61M / 1.24M / 2.51M (about 6.7k per item at any length for PostgreSQL; the whole probe at 320 items 5.22M -> 2.88M, SQLite 5.20M -> 3.27M). A tuple that grows by one element per step (`[...Acc, X]`, the counters) is still N^2/2 elements but about 1 instantiation each, 50k at 320. `test/stress/select-list-320-items.test-d.ts` pins the row type of 320 items (both dialects, aliases, CORE-11).
- **Cost.** `typecheck:test` 17,079,904 -> 17,179,980 instantiations (+0.6%, mostly a little more per item for a long expression, e.g. test/full/expr-174-long-chains).

## 2026-11-20 Review #175 follow-ups: TYPE-18 for domains and composite types, constraints follow their columns (track A; #179 item 4)

- **Which columns use a type.** A domain column's type is its base type, so the type cannot be found from it. `ResolveUserType` gives `schema.name` of a domain or composite type as a third item, the column keeps it as its declared name, and the table records it in a sparse `user_types` map (CREATE TABLE through the pending state `pendingUserTypes`, ADD COLUMN at once; DROP / RENAME COLUMN keep it in step). `JsqlDbTypeInUse` / `JsqlDbDropTypeUsers` (were the enum-only `JsqlDbEnumInUse` / `JsqlDbDropEnumUsers`) read the column type for an enum and `user_types` for the others: DROP DOMAIN / DROP TYPE of a used domain or composite type is 3212, CASCADE drops the columns. The columns go through `JsqlTableDropColumns` (DROP COLUMN's own path), so order, spellings, the primary key and constraints follow (the enum CASCADE left `order` stale before).
- **Constraints know their columns.** A table's `constraints` is `{ names, columns }`, `columns` mapping a named constraint to the union of the columns it involves: the column of a column constraint, the list of PRIMARY KEY / UNIQUE / FOREIGN KEY, and for a CHECK the table's columns its expression names (`SkipBracketedUntil` collects the names while it skips the group, flag `Collect`; `ParenGroupNames`). PostgreSQL drops the constraints that involve a dropped column, with or without CASCADE: DROP COLUMN and the TYPE-18 CASCADE remove them from `names` (ON CONFLICT ON CONSTRAINT then gives 2220); RENAME COLUMN renames them. ALTER TABLE … ADD CONSTRAINT records the name and columns in one table rewrite.
- **Not done:** a view over a domain or composite column is not dropped by CASCADE (a view keeps no declared types; enum views are); a FOREIGN KEY of another table that references a dropped column is not dropped; constraints with default names (`t_c_key`) are not tracked (as before); ALTER COLUMN … TYPE does not update `user_types`.
- **Cost.** Facts on every column (`user_type` in `column_facts`) cost +300k instantiations on test/dialects alone and were replaced by the sparse map; two table rewrites per ALTER ADD CONSTRAINT cost +140k on one test file and became one. The state is changed with `ReplaceProp` / `JsqlDbSetProp` / `OmitProp` only (#192); `JsqlConstraints<Names, Columns>` builds `constraints`. `typecheck:test` against main-track 4cc18d4: 19,631,110 -> 19,722,157 without the new test file (+0.46%), 19,862,307 with it.

## 2026-11-20 Review #175 follow-ups: names through views, CTEs and subqueries (track A; #179 items 5a, 5b; SQLT-67, DML-20)

- **One shape for SELECT-made relations.** `OutputRelation<Db, Ret, Order>` (src/parser/parser-scope.ts) turns a SELECT result into the columns of a view, a CTE or a derived table, and of SQLite `CREATE TABLE … AS`: with its output order when the result has one, and where names match case-insensitively (SQLite, `foldQuoted`) keyed by the folded name with the output names as `spelled`, exactly like a table. So `select conversationid from recent` finds a view column `conversationId` (was 2307 in Signal v1450), and returns it as `conversationId`; aliases and expression keys alike.
- **Entries carry it.** A CTE or derived-table scope entry has `order` and `spelled` (`CteAsFromEntry` copies them); `EntryData` (parse-select-resolve.ts) returns the entry itself for those, so the result key of a column reference, `*` and `alias.*` read them as they read a table. `*` from a CTE or subquery now follows its output order in both dialects (5b), which a set operation matches by position.
- **CTE / view column lists** keep the written spelling in SQLite (`with c(Cid) …` returns `Cid`), and the view's duplicate check (3911) compares folded names there.
- **Cost.** `typecheck:test` 20,010,282 -> 20,109,593 without the new test file (+0.5%), 20,377,588 with it.

## 2026-11-20 SQLite compatibility from the Signal proof (#195, track A; not spec-derived, spec PR #19 "for now A"; SQLT-7, SQLT-20)

- **NUMERIC affinity compares with and is assigned from and to text and numbers.** New dialect fact `comparisonClasses` (src/core/dialect.ts): the type names whose comparison class differs in a dialect; SQLite has `{ numeric: "affinity" }`. The class "affinity" is, like "unknown", compatible with every class (`AnyComparisonClass`, src/core/comparison-classes.ts) and is a LIKE operand. `SameComparisonClass`, `MergeComparison`, BETWEEN, LIKE, IN (list and subquery), `CASE x WHEN`, INSERT … VALUES, INSERT … SELECT, UPDATE SET and DEFAULT pass `ComparisonClassesOf<Db>` (a small object, so the cache stays shared). `AffinityTakesAnyValue` (#169) and its fact `anyValueColumnTypes` (#180) are gone: they are the same rule. Not passed (still the shared table): array element unification and set-operation columns (`UNION` of a NUMERIC and a TEXT column is still an error: its result type is a separate question) and the result type of CASE branches. TEXT against a number (`text_col = 1`, Signal v15) and TEXT into INTEGER (v1290) are not this rule and stay errors.
- **Single-quoted column name.** Fact `stringColumnNames`: in a column definition (CREATE TABLE, ADD COLUMN) a string is the name (`ColumnNameToken`, src/parser/parse-create-table.ts), folded like a quoted name (SQLT-27, ASCII only: STMT-25) with its spelling kept as the result key (SQLT-28). Other places (INSERT column list) still take identifiers only.
- **Bare name as DEFAULT.** Fact `bareNameDefault`: `DEFAULT standard` (one unqualified identifier, also a quoted one) is checked as the string literal `'standard'`; a qualified name stays the 1900 "DEFAULT expression without parentheses".
- **ALTER COLUMN in SQLite.** Fact `alterColumn` ("full" / "not-null"): SQLite takes `ALTER [COLUMN] c SET NOT NULL` and `DROP NOT NULL`, typed as in PostgreSQL; every other action is the `pg-alter-column` error 1900, now checked by the ALTER COLUMN parser (`AlterColumnFormError`) instead of the phrase row `alter column` (removed). Side fix: `ALTER c TYPE …` without COLUMN in a SQLite chain was accepted; it is 1900 now. **Runtime needs SQLite ≥ 3.53** for these two forms (node 26's node:sqlite and better-sqlite3 here ship 3.54.1; test/runtime/sqlite-compat-195.test.ts).
- **Signal proof** (#148, each migration alone against the schema before it): 30 dbtyper errors -> 2 with this branch and main-track's other fixes (#193 and the FROM fixes): 2500 (v15, `TEXT = 1`) and 2510 (v1290, TEXT into INTEGER); every NUMERIC, quoted-name, bare-DEFAULT and ALTER COLUMN error is gone.
- **Cost:** `typecheck:test` 19,549,298 -> 19,597,439 instantiations without the new test file (+0.25%), 19,997,601 with it.

## 2026-11-20 Review #175 follow-ups: names fold ASCII only (track A; #179 item 5d; STMT-25, SQLT-67)

- **Lexer.** An unquoted word is folded with TypeScript's `Lowercase` only when it is all ASCII; a word with a non-ASCII character (the identifier reader marks it, `nonAscii: "seen"` in the result of `ReadTokenChars`) is folded character by character, A-Z only (`FoldAsciiChars`, src/lexer/sql-lexer-chars.ts), as both engines do: `Імя` stays `Імя`, `NAMEІ` is `nameІ`. SQLite's quoted names and the keys of SQLite `CREATE TABLE … AS` use `FoldAsciiCase` (cheap when `Lowercase` changes nothing). A SQLite token keeps `written` only when it differs from the folded name.
- **Cost.** `typecheck:test` 19,534,078 -> 19,715,753 without the new test file (+0.93%: one more field per token), 19,741,176 with it.

## 2026-11-20 SQLite json_each / json_tree in FROM (#198, track A; SQLT-69…SQLT-72, design dbtyper-spec#22)

- **Catalog rows of a new kind "table".** `json_each` and `json_tree` are rows of `SqliteFunctions` with kind `"table"`, arity rule `jsonTable` (1 or 2 arguments, error 1937 naming the function: an arity rule may now carry `"name"` and a range `min…max`) and parameter types `[text, text]` (SQLT-71: a parameter in either position is `string`, through the existing probe of function arguments). Their columns are a new `tables` member of the `functionCatalog` fact (`SqliteTableFunctions`; PostgreSQL: none). A "table" row is a FROM item only: the one catalog resolver answers the unknown-function error (3619) for it elsewhere, as SQLite does, and in FROM checks the arguments and returns no value.
- **FROM parsing reuses the PGT-32 path.** `ParseFromFunction` (parse-select-from.ts) takes the dialect's table-function names besides `unnest` / `generate_series`, resolves the call marked `from: true` in the scope of the items before it (so `t.col` and unknown columns behave as for `unnest`), and puts the `tables` columns under the alias (or the function name). No column-alias list (Not yet).
- **Comma (SQLT-72, SQLT-Q15 A).** `,` now ends a FROM item like a join word; the join chain reads it: before `json_each(` / `json_tree(` (`StartsTableFunction`) it is the `CROSS JOIN` item parser (`ParseCrossJoinItem`, shared with `CROSS JOIN`), any other comma stays 1115 (it used to be raised by the alias reader after an unaliased table, now by the join chain: same code and message).
- **Types (SQLT-70, SQLT-Q14 A).** Three SQLite type-map names: `json_key` (`Integer | string`), `json_value` (`Integer | number | string`), `json_type` (the eight names); `Integer` is `bigint` in big-integer mode. The parameter map takes number, bigint and text for the first two. Comparison class "unknown" (compatible with all), like `typeof`.
- **Cost:** `typecheck:test` (TS 7.0.2) without the new test files 19,550,148 -> 19,581,722 instantiations (+0.16%); with them 19,872,962.

## 2026-11-20 Review #175 follow-ups: the table keeps its PRIMARY KEY (track A; #179 items 1, 5c; SEL-27, CORE-15)

- **Shape.** A table has `primary_key: { columns; name }` (`JsqlPrimaryKey`, src/core/jsql-utils.ts) when it has one: the columns as a union of keys, and the constraint name `DROP CONSTRAINT` matches (a named table constraint's, else PostgreSQL's `<table>_pkey`; an inline `CONSTRAINT n PRIMARY KEY` keeps the default name, a known gap). CREATE TABLE takes it from the column stack (`StackPrimaryKey`, the name through the pending state `pendingPkName`); `ALTER TABLE … ADD [CONSTRAINT n] PRIMARY KEY` and `ADD COLUMN … PRIMARY KEY` set it; DROP CONSTRAINT of its name and DROP COLUMN of one of its columns remove it (as PostgreSQL drops the constraint); RENAME COLUMN renames it. SQLite rowid tables do not carry it (no rule reads it there). `FlattenedJsqlDatabase` keeps it.
- **CORE-15 (5c).** ADD PRIMARY KEY or ADD COLUMN … PRIMARY KEY on a table that has one is 1519 MULTIPLE_PRIMARY_KEYS.
- **SEL-27 (item 1).** In the PostgreSQL GROUP BY rule, a FROM table whose whole primary key is among the GROUP BY keys (`alias.c`, or a bare `c` the alias has) makes all its columns grouped: the check gets one more key whose parts are those columns, qualified and bare (`WithPkGroupedColumns`, parse-select-grouped.ts); `ExprValidInsideGroupedSelection` is unchanged. Views, CTEs and subqueries have no key.
- **Cost.** A conditional on a naked type parameter (`Pk extends JsqlPrimaryKey ? { …; primary_key: Pk } : …`) put a substitution type into every table and cost +6.1M instantiations on the test config; `JsqlCreateTable` therefore takes the columns and the name as two string parameters and tests `[PkColumns] extends [never]`. `typecheck:test` 16,979,764 -> 17,020,857 without the new test file (+0.24%), 17,328,762 with it.

## 2026-11-20 Review #175 batch 2 remainder (#180, track A; DLCT-2, DLCT-4, DLCT-5, EXPR-5, EXPR-20, SQLT-9, CORE-6, #167, #174)

- **One type-name parser.** CAST and `::` read the type name with `ParseSqlTypeNameWords` (src/parser/parse-sql-type-words.ts), the words-only entry point next to `ParseSqlType`: the same word rule (`CollectSqlTypeWords`), a `schema.` prefix, a `(…)` modifier stepped over, the zone words of `timestamp(3) with time zone`, one `"[]"` per dimension; no type map (the cast resolver applies the dialect once). The cast parser has no type-name code left. Behaviour: in PostgreSQL a word that does not continue a known type name ends a cast's type (`cast(x as int nut)` is 4501, `x::int g` is `x::int` with alias `g`), and `x::text collate "C"` is a COLLATE after the cast (the words used to take `collate "C"` as part of the type name).
- **`declaredTypes` split by rule (DLCT-2, DLCT-4).** New facts `typeNameWords` (`PostgresTypeNameWords` table, or "any"), `userTypes` (CREATE TYPE / DOMAIN names, schema-qualified type names), `valueMismatch` ("incompatible" / "storage-class") and `anyValueColumnTypes` ("numeric" / never, SQLT-7). `declaredTypes` stays as the one rule fact (a name is the type vs. the name decides an affinity, `SqliteTypeKey`), read only in dialect-types.ts (`DialectColumnTypeName`, `DialectCastRow`).
- **Nesting limit 8 for parentheses, function calls and CASE (#174 leftovers; spec answer: ≥ 8).** One counter in `ExprParseEnv.depth` (`NestingLimit`, parse-expression-primary.ts): a call's arguments and a CASE are parsed one level deeper and the caller goes on at its own level (siblings do not add up); past 8 levels the error is 5020, now "Parentheses, function calls and CASE are nested more than 8 levels deep; …". To fit 8 in a scalar subquery, every level costs fewer instantiation levels: `ParseOrScalarUntyped` parses its first operand at the operator level and runs comparison, AND and OR after it, not around it (only `NOT` / `EXISTS` first go the long way), and an operand of `+` / `-` runs the `^` loop after the unary operand (`ParseMulAfterUnary`). Measured (TS 7.0.2): `c1 + (…)` now fits 10 levels in a scalar subquery (was 6) and 12 in a select list; 8 of each kind and mixed fit in a subquery, CTE, WHERE, INSERT VALUES, UPDATE SET. Nested calls deeper than 8 (they fitted up to about 14) are now 5020 instead of working: one limit for all three. The `-` chain limit (5021, 20) stays.
- **A function call as a right operand** (`c1 + abs(c2)`, `2 * coalesce(c2, 0)`) was 1007 "Unexpected token at: (" (found here; `TryColumnOperandScalarUntyped` rejected `(`). The call after its name is now one type, `ParseCallAfterName` (with or without the arithmetic tail), used by both places.
- **Parameter loop (measured, no change).** The confirming round of `Derive` (src/core/param-probe.ts) has the same type arguments as the result parse, so TypeScript reuses it: skipping it saves 88 instantiations of about 28,000 for a one-parameter WHERE. The one extra parse of a statement with parameters is the probe round, which the design needs (CORE-6: the types come out of the parse).
- **Positional parameters past the limit (#167 edge).** `$200` or `?250` in the SQL is 2407 TOO_MANY_PARAMETERS where it is read (it was 1105 "Expected semicolon after SELECT": `Dec` has no number past 199). More than 200 `?` with fewer values is 2404 at the first `?` without a value (test/stress/params-limit-*.test-d.ts).
- **SQLite `-?` (lexer).** Where `?` is a parameter (`question-params`) it never joins an operator: `-?`, `=?`, `<>-?` are the operator(s), then the parameter (`ReadOperatorIn`, sql-lexer.ts).
- **SQLT-9.** A declared BOOLEAN column is a SQLite condition (`where flag`, `not flag`, `case when flag`): it already worked through `booleanType`; now tested.
- **Cost:** `typecheck:test` without the new test file 16,034,777 -> 16,072,630 instantiations (+0.24%); with it 16,716,242. `typecheck:stress` 55,406,471 -> 56,173,378 (with the two new 201-parameter statements).

## 2026-11-20 Review #175: one alias parser (track A; not spec-derived)

- **One reader of `[AS] alias`.** `ParseAlias` (src/parser/parse-alias.ts) serves FROM / JOIN tables, FROM functions, CTE and derived-table aliases, and the target of INSERT, UPDATE, DELETE and DELETE USING. Each place is an `AliasRow`: the tokens that mean "no alias", whether a bare alias is allowed (`allowed`, `never` for INSERT, `dml` = the `bareDmlAlias` fact, error 1309 on SQLite), the errors after `AS` and for a bare non-name, and the tokens that must follow (INSERT `(`/VALUES/SELECT/DEFAULT, UPDATE `SET`). The callers only build the scope entry.
- **Behaviour changes where a copy was wrong.** A bare alias that is a non-reserved keyword (`from users type`, `(select …) key`, `from c type`) was rejected by FROM, CTE and derived-table copies (`TokenIdent`; the DML copies took `AsIdent`); `DELETE … USING t AS x` took the `AS` for the alias and left `x` behind. An error leaves the rest at the offending token (a `;` is no longer swallowed). A bare non-name after USING is left unread (the statement end is then expected) instead of being eaten.
- **Not done:** the table name of FROM (CTE scope, function names) is still read by `ParseFromTableAfterLeadingIdent`; it is not one of the nine places of the finding.
- **Cost:** `typecheck:test` 16,087,530 -> 16,306,287 instantiations (+1.4%, without the new test files).

## 2026-11-20 Review #175 batch 1: schema shape and lexer (track A; #150, #151, #172; SCHEMA-10, SCHEMA-17, SQLT-28, CORE-15)

- **Declared order (#150, SCHEMA-10).** A table or view shape has `order`: its column keys in declaration order (CREATE TABLE from the column stack, `CREATE TABLE … AS` and views from the SELECT's output order). `JsqlDbReplaceColumn` appends an added column and drops a removed one; `JsqlDbRenameColumn` (new) keeps a renamed column in place. INSERT without a column list and `*` / `alias.*` (so also a `select *` arm of a set operation) read it; a CTE or subquery entry has no order and keeps the old key-order fallback (`UnionToStringTuple`). `FlattenedJsqlDatabase` carries `order` and `spelled` across `.apply()`.
- **Declared result keys (#151, SQLT-28 as corrected by the spec).** Where names match case-insensitively (SQLite, lexer fact `foldQuoted`) the result key of a plain column reference (bare, qualified, quoted, in `*` and RETURNING) is the declared spelling, as both drivers return it; an alias and expression text stay as written. The spelling is read from the name token's `written` while CREATE TABLE / ADD COLUMN / RENAME COLUMN reads it, travels in the database state as `pendingSpelled` (like `pendingConstraints`) and ends in the table's sparse `spelled` map; PostgreSQL tables never get one. `CREATE TABLE … AS` in SQLite lower-cases its keys and keeps the output names as spellings. Pin changed: test/sqlite/sqlt-25-26-27-28-29-names.test-d.ts.
- **#172.** `CREATE TABLE IF NOT EXISTS <existing> …` parses and checks the rest of the statement as if the table were new (body or `AS SELECT`), then keeps the old schema. `ParseCreateTableBodySkipOnly` is gone.
- **CREATE TABLE checks.** A `,` followed by `)` is 1520 EXPECTED_COLUMN_AFTER_COMMA_IN_CREATE_TABLE (`ParseCreateTableAfterComma`, used after a column and after a table constraint); a second PRIMARY KEY (inline or table constraint, any mix) is 1519 MULTIPLE_PRIMARY_KEYS. A name given twice in a view's column list is 3911 DUPLICATE_VIEW_COLUMN in both dialects (SCHEMA-17).
- **Lexer.** One whitespace list `Whitespace` (form feed added) for the lexer and the parser monad. An unquoted identifier may hold `$` after its first character and any non-ASCII character anywhere (`AsciiChar` decides). An unclosed `/*` is 1011 UNCLOSED_BLOCK_COMMENT. New lexer fact `nestedComments`: PostgreSQL comments nest, SQLite's end at the first `*/` (as the run-time scanner already did).
- **Limits.** A non-ASCII unquoted name is lower-cased by TypeScript's `Lowercase`, which folds non-ASCII letters too; both engines fold ASCII only. SQLite lookups into a view, CTE or subquery match the key case-sensitively, so a mixed-case declared column (now keyed `Mixed`) read through a view as `mixed` is not found (aliases and expression keys had this before).
- **Cost.** Mapped tuple types for the order (`{ [I in keyof Stack]: … }`) cost +2.8M instantiations on test/dialects alone (they stay deferred in every table type); the order is built by tail recursion instead. A generic `… extends infer T extends JsqlDataShape` check in the constraint-name helpers cost +1.4M and was dropped (the new optional shape fields are `unknown` instead). `typecheck:test` 16,114,365 -> 16,411,550 on the existing tests (+1.8%), 16,719,698 with the new test file; `typecheck:stress` 55,414,173 -> 55,973,865 (+1.0%).

## 2026-11-20 Review #175: one name parser (track A; not spec-derived)

- **One reader of `[schema.]name`.** `ParseNameParts` (src/parser/parse-qualified-name.ts) replaces the copies in CREATE TABLE / TYPE / DOMAIN / VIEW, ALTER TABLE, ALTER TYPE, DROP and the table references of INSERT, UPDATE and DELETE (FROM and USING). Each caller is a data row (`NameRow`): its two "expected a name" errors, the tokens that may follow, the errors for a bad tail (unqualified / qualified), whether the rest is skipped after an error, and the schema of an unqualified name (`home`: default schema, `UnqualifiedSchema`, or left to the caller). The three DML copies of the table lookup (unknown, view, found) are `ParseTableRef` (src/parser/parse-table-ref.ts).
- **Behaviour changes where a copy was wrong.** CREATE VIEW read `TokenIdent` only, so a non-reserved keyword as view name (`create view type as …`, `create view public.key as …`) was 3900 / 3901; it is `AsIdent` as in every other copy (tests review-175-name-parser-view-keyword-name-*). A name that fails now leaves the rest at the bad token, not after it, so a `;` is no longer swallowed together with the next statement. In CREATE VIEW a bad tail after `schema.name` is reported before an unknown schema (syntax first, as in DROP).
- **Alias.** The alias after the name is the next entry (`ParseAlias`).
- **Cost:** `typecheck:test` 16,034,396 -> 16,082,261 instantiations (+0.30%, with two new test files).

## 2026-11-20 Review #175 batch 4: statements and DDL (track A; #154, #157, #158, #159, #165, #171; STMT-18, STMT-19, STMT-Q2, SCHEMA-21, SCHEMA-23, SCHEMA-29, PGT-8, PGT-13, PGT-15, CORE-16, CORE-17, SQLT-11, SQLT-18, SQLT-Q8)

- **Second words (#158).** CREATE / ALTER / DROP dispatch on the parsed forms (list `ParsedForms` in src/parser/statement-keywords.ts); any other second word is skipped only if it is in the dialect's `skippedForms` fact (rows `PostgresSkippedForms`, `SqliteSkippedForms`), else 1936 UNKNOWN_STATEMENT_FORM / 1933 (with "did you mean", the STMT-19 one-edit rule) and 1934 EXPECTED_STATEMENT_FORM for `create;`. `CREATE UNLOGGED TABLE` is a table, `DROP DOMAIN` removes a domain (a fourth row of the one DROP parser; 3308 TYPE_IS_NOT_A_DOMAIN).
- **Other engine, not a typo (DSEL-7, SPEC-Q 2 → B).** A first word or a CREATE / ALTER / DROP second word that only the other dialect has is that dialect's other-dialect error (1900 `CREATE SEQUENCE is PostgreSQL-only; this database is SQLite`, 1901 `PRAGMA is SQLite-only; this database is PostgreSQL`), from the fact `otherDialectForms` of each row (`OtherDialectFormError`); the SQLite row derives its lists from the PostgreSQL ones (`PostgresOnlyStatementKeywords`, `PostgresSkippedForms` minus SQLite's). The unknown-form error stays for typos. Cost +0.07% (16,028,721 -> 16,040,128).
- **STMT-Q2.** `ALTER VIEW | MATERIALIZED VIEW | SCHEMA … RENAME` and PostgreSQL `CREATE TEMP` are 1935 UNTRACKED_SCHEMA_CHANGE (other ALTER VIEW / SCHEMA forms stay skipped).
- **#157.** A statement starting with `(` is a parenthesised query, typed like the query (`ParseParenthesizedQuery`); a set-operation arm may be `(SELECT …)`. A CREATE TABLE IF NOT EXISTS of an existing table now steps over its body (it used to leave `(…)` as the next "statement").
- **One-dialect DDL needs no condition in the dispatch.** `CREATE OR REPLACE`, `MATERIALIZED`, `UNLOGGED`, `DOMAIN`, `ALTER TABLE IF` are phrase rows (src/core/dialect-constructs.ts) and parsed as in PostgreSQL; CASCADE / RESTRICT, a DROP name list, `IF [NOT] EXISTS` on a column, OWNER TO / ROW LEVEL SECURITY and a DEFAULT expression without parentheses are construct rows checked by their parsers. `tempObjects` is read only for TEMP; `ParseSqliteCreate` / `ParsePgCreateView` are gone, `SqliteTableBuilt` is `RowidTableBuilt` (fact `rowidTables`).
- **ALTER TABLE checks as CREATE TABLE does.** A missing column in ALTER COLUMN is 3209 (#154: it removed the table); `alter table t;` is 1611 EXPECTED_ALTER_TABLE_ACTION; `SET DEFAULT` is checked like a column DEFAULT (CORE-16, `ParseDefaultValue`); ADD UNIQUE / FOREIGN KEY check their columns and REFERENCES target (CORE-17). `ADD COLUMN IF NOT EXISTS`, `DROP COLUMN IF EXISTS`, `DROP COLUMN c CASCADE | RESTRICT` (PostgreSQL; 1612 for a broken IF), `DROP TABLE | VIEW | TYPE | DOMAIN a, b`, `DROP SCHEMA … CASCADE`. Non-reserved keywords are names in ALTER TABLE (#165).
- **Type names (#159, #171).** In a `named` dialect a word joins the type name only where a known name of several words goes on (`TypeNameContinuations`: double precision, character varying, … with time zone, interval fields); `c int nut null` is 1505 at `nut`. Interval fields and precision are `interval` (PGT-8). A bad modifier (`varchar(x)`, `numeric(10, x)`) now reports 5101 / 5105 instead of falling through to 1505.
- **ALTER TYPE (#171).** `RENAME VALUE 'a' TO 'b'`, `ADD VALUE IF NOT EXISTS`, `BEFORE | AFTER 'x'` (the label lands in place); 3307 ENUM_VALUE_DOES_NOT_EXIST, 4003 EXPECTED_TO_IN_RENAME_VALUE. `CREATE TYPE t AS (…)` registers a type of kind `composite` (PGT-15: no TS mapping, CORE-14 at use; the attributes are not read).
- **SQLite.** A STRICT column needs a type (SQLT-11); a table PRIMARY KEY / UNIQUE column may have COLLATE and ASC / DESC (SQLT-18). SQLT-Q8 B: every declared type name but SERIAL is typed by affinity; the PostgreSQL-only type-name list (`PgOnlyTypeNames`, the `pg-type-*` construct rows, the CAST check) is removed; no code retired (they used 1900).
- **DEFAULT cost.** The DEFAULT value is checked by `ParseDefaultValue`, which knows nothing of the table being built, and the column parser goes on from its small result: 100 columns with `default 0` 1.53M -> 0.43M instantiations, `default (0)` 2.30M -> 0.49M; 200 such columns (was TS2589) 0.80M (test/stress/create-table-200-default-columns).
- **Cost:** `typecheck:test` without the new test files 15,625,191 -> 15,648,190 instantiations (+0.15%); with them 16,034,770.

## 2026-11-20 Review #175 batch 6: run time (track A; #156, #169, #170; RUN-3, RUN-4, RUN-12, RUN-20, SQLT-4, SQLT-7, PARAM-14)

- **#169, SQLT-7 (spec A).** A SQLite NUMERIC-affinity column, and every expression typed by its affinity, reads as `number | string`, plus `bigint` in big-integer mode; a NUMERIC parameter takes `number | bigint | string`. Writes accept text and numbers: `AffinityTakesAnyValue` (src/core/dialect-types.ts, read by the INSERT/UPDATE value check and the column DEFAULT check) gives no 2507/2508/2510 for any value into a `numeric` column of an `affinity` dialect. DATE, JSON, BOOLEAN keep their own types (a number into DATE is still 2510). Test from Signal's schema (`x STRING DEFAULT ''`, `INSERT … SELECT` of a STRING column) in test/sqlite/sqlt-4-7-….
- **#170.** The drivers leave out values the SQL does not read: SQLite counts positional slots (`?`, `?NNN`, named ones as SQLite numbers them) and the names of `:a`, `@a`, `$a` in one scan (cached per text); PostgreSQL cuts an array at the highest `$n`. `:name` maps already sent only the used keys.
- **#156 (STMT-22).** A driver config may carry `singleStatement: true` (both SQLite drivers: node:sqlite drops the rest silently, better-sqlite3 throws); `ParamsDriverConfig<Config, Values, ForQuery>` keeps it for `query` / `stream` and drops it for `apply`, `ParserSyntaxOf` turns it into the flag `single-statement`, and the statement loop reports the new error 1932 MULTIPLE_STATEMENTS_IN_QUERY when a second statement follows. The flag is a parameter of the statement loop (`Single`), because the monad may only be read with `PeekToken`. An intersection type for the query config cost +1.5M instantiations; the third parameter of `ParamsDriverConfig` costs nothing.
- **RUN-12.** `stream` of a statement without rows rejects with the 3501 text on every driver: node:sqlite looks at `columns()`, PostgreSQL describes the statement first (`.describe()`, one extra round trip, `columns` is empty for NoData).
- **RUN-3.** A driver names the schema its engine starts with (`defaultSchema`: SQLite `main`, PostgreSQL `public`); `sqlMigrations` reads it when no `defaultSchema` is given, so the run-time value matches the type level.
- **RUN-4.** `TEST_MIGRATIONS` is now `DBTYPER_TEST_MIGRATIONS`, no old alias.
- **RUN-20.** `SqliteSqlDriver<Bigint>` and `PostgresSqlDriver<Bigint>` are the `SqlDriver<…>` aliases next to the config types `SqliteDriver` / `PostgresDriver`.
- **Run-time scanner.** `E'…'` strings take a backslash escape (PostgreSQL rows); `:x` after a word, `]`, `)` or `[` is a slice bound, not a parameter; `name in params` became `Object.hasOwn`. test/runtime/sql-text-scanner.test.ts and test/framework/lexer-scanner-cases.test-d.ts read one case table (test/test-utils/scanner-cases.ts). Found: the lexer nests block comments in SQLite, SQLite does not (not fixed here, lexer is batch 1).
- **`.apply()` cost.** The chain type is no longer flattened at every step, only in `database()`: `typecheck:test` 12,235,282 -> 11,932,352 instantiations (-2.5%, with the new tests).

## 2026-11-19 Review #146 leftovers of batches 2 and 3 (track A; DLCT-4, FCAT-2, MOD-1)

- **One SET parser.** `src/parser/parse-set-assignments.ts` parses `col = expr, …` for UPDATE SET and ON CONFLICT DO UPDATE SET (`ParseSetAssignments`, kind `"update"` / `"upsert"`: clause name, error codes and end tokens are one `SetKinds` row) and resolves the values (`ResolveSetAssignments`). UPDATE resolves after FROM, DO UPDATE SET at the end of its list. Behaviour changes: DO UPDATE SET accepts a non-reserved keyword as column name (as UPDATE SET did; test `insert-do-update-set-keyword-column-name`), and a syntax error later in a DO UPDATE SET list now wins over a value error earlier in it (values are resolved after the list, as in UPDATE).
- **Function table in the Dialects row.** `functionRows` and `functionHints` are facts of `Dialects` (src/core/dialect.ts), read through `FunctionRowsOf` / `FunctionHintsOf`; `Catalogs` and `OtherDialectHints` are gone. The constructs and phrase tables moved to `src/core/dialect-constructs.ts` (dialect.ts 443 -> ~330 lines).
- **function-catalog.ts split by concern:** row lookup and predicates (function-catalog.ts), argument-count rules (function-catalog-arity.ts), result codes and nullability (function-catalog-result.ts).
- **Cost:** `typecheck:test` 12,223,813 -> 12,244,305 instantiations (+0.17%).

## 2026-11-19 Dialect seam review, batch 1 (#146, #147; DLCT-2, DLCT-4, DLCT-5, PARAM-15, SQLT-55)

- **`ddl` split** into facts named for rules: `tempObjects`, `schemaStatements`, `unsupportedStatements` (ATTACH/DETACH as data), `constraintOnConflict`, `shortGenerated`, `currentDatetimeType`, `addColumn`. `ddl` stays for `parse-create-view.ts` only (batch 3 splits it).
- **PARAM-15.** `postgresSqlDriver` no longer rewrites `?`; the `$$` fact moved into the `lexer` row (`dollarStrings`; `"dollar-strings"` left `LexerFeatures`). `bind-positional-params-for-pg.ts` is now used only by its test (batch 4 may delete it).
- **SQLT-55.** `ON CONFLICT <action>` on a column or table constraint is checked by one shared `OnConflictClause`; new code 1920 UNKNOWN_CONFLICT_ACTION "Expected ROLLBACK, ABORT, FAIL, IGNORE or REPLACE after ON CONFLICT". A table `ON` not followed by `CONFLICT` is now an error (was skipped).
- **Behaviour notes.** `DROP TYPE` in a SQLite chain is the 1900 phrase error (like `CREATE TYPE`); `CREATE SCHEMA` keeps 1900 and `DROP SCHEMA` 1915 (SQLT-26). `decimal` columns normalize to `numeric` (one alias table). A lexer without a dialect flag lexes `$$` strings.
- **Cost:** `typecheck:test` 11,824,920 -> 11,810,566 instantiations (-0.1%).

## 2026-11-19 Parameter probes: one round binds every probe it finds (#143, track A; CORE-6, CORE-7)

- **Why.** The probe loop (src/core/param-probe.ts) parsed the whole statement once per parameter, and `Params` is a type argument of every parser alias, so nothing is cached between rounds: O(N²), and a WHERE with ~35 parameters hit the 5M instantiation cap (TS2589).
- **How.** `ParamProbeFound` carries a `more` list of further `[key, type]` bindings; `Derive` binds all of them (`BindProbes`, the first binding of a key wins; a later position is checked against it in the next round, as before). Collection points, all inside the existing parser: AND / OR (`MergeBoolBinary` via `CollectParamProbes`), the cells of all VALUES rows (`InsertValuesRowProbes` carries the probes from row to row), UPDATE SET and ON CONFLICT DO UPDATE SET assignments, parameter operands sharing one peer (IN lists, BETWEEN), and the later arguments of a catalog-typed function call.
- **Order kept.** An earlier error is never replaced by a later probe or value (`CollectParamProbes` returns the earlier result unless both are probes): the spike returned the right side when the left was a non-probe error, which swallowed a CORE-7 on the left and the PARAM-14 read mark (a wrong value passed). A peer that is itself an unbound probe is skipped. `:p0 = :p1` after `c0 = :p0` is still CORE-7 (a bound parameter is no peer): bug #145, same on main-track before.
- **Numbers** (TS 7.0.2, `tsc --extendedDiagnostics`): test config 11.83M → 12.06M (with the new test/full/core-6-probes-one-round.test-d.ts); stress config without the new files 24.96M → 16.50M; each new stress file (100 / 150 parameters, 14 statements: WHERE AND and OR, INSERT one row and N/5 rows, DO UPDATE SET, UPDATE SET, IN, a good and a wrong-last-value call each) 9.4M / 16.1M for PostgreSQL, 9.6M / 17.1M for SQLite, every single statement well under the 5M cap. The stress files are generated by scripts/gen-param-stress.ts.

## 2026-11-19 Runtime robustness: stream binding, migration caller detection, nest test in CI (#137, track A; RUN-4, RUN-12, RUN-17)

- **`stream`** is called as `db.stream(...)` on the driver object (like `query`), so a class-based driver keeps `this`.
- **RUN-4.** `migrationCallerFile(stack)` (src/core/sql-migrations.ts) returns the first stack frame outside dbtyper's own `src/`/`dist/` folder and `node:` internals; frames with or without parentheses, `file://` URLs or paths, any extension. `migration()` under `DBTYPER_TEST_MIGRATIONS` accepts `.js`, `.mjs`, `.cjs` and throws for anything else (`.ts` under tsx). Not solved: with `--enable-source-maps` a compiled `.js` may be reported as its `.ts` source.
- **RUN-17** test is wired into `test:ci` as `node --import tsx --test packages/dbtyper-nest/test/*.test.ts`.

## 2026-11-19 Type-name table for casts, column types, value checks (#128, #135, track A; DLCT-5)

- **One table in `src/core/dialect.ts`.** `DialectCastRow<Db, N>` gives `[result type name, guard]` for a written type name: PostgreSQL reads the data table `NamedCastRows` (an unlisted name is its own type), SQLite gives the type of the name's affinity (`SqliteTypeKey`, now only used inside dialect.ts). `ResolveCastFromShape<Db, Ev, N>` is the single cast rule over that row (guards "no-boolean" / "no-number" give 4503 / 4504); `ResolveCastForDialect` has no dialect branch. `DialectColumnTypeName` (column types, SQLT-17 other-dialect errors) and `ValueMismatchError` (INSERT/UPDATE value check, SQLT-43 vs the PostgreSQL error) moved there too. `CastTypeParts` is gone: a cast AST keeps the written type words in both dialects, the dialect is applied once, where the type is resolved.
- **Comparison rules** need no dialect table: `SameComparisonClass` reads `ComparisonClassOfType` (src/core/comparison-classes.ts), keyed by canonical type names that both dialects produce; nothing translates there.
- **The fact stays `declaredTypes`** ("named" / "affinity"): it now selects how the table reads a name (and whether user types exist), so the name is right.
- **Small behaviour note:** a SQLite cast to a schema-qualified type name (`main.foo`) is classified by its last part (like PostgreSQL's table lookup) instead of the whole dotted string.
- **Cost:** `typecheck:test` 11,321,720 -> 11,334,725 instantiations (+0.1%).

## 2026-11-19 DDL in query is unknown, unused parameters accepted (#136, track A; SCHEMA-6, STMT-Q5, PARAM-14)

- **SCHEMA-6, STMT-Q5.** `ParseSqlStatement` marks the successful result of CREATE / ALTER / DROP and of skipped statements (also TRUNCATE, SET ...) as `{ returning: null; ddl: true }`; `ApplyStatements` keeps the mark; `QueryReturnType` gives `unknown` when the LAST statement is marked, `[]` for INSERT/UPDATE/DELETE without RETURNING (CORE-13). So `truncate table t;` is `unknown` (STMT-18 Check), not `[]`; its test changed.
- **PARAM-14.** A parameter still without a type after the probe loop (src/core/param-probe.ts) is either read by the SQL (CORE-7, 2405) or not read at all. The loop tells them apart by one more parse with that parameter marked `param-read-probe`: both reading sites (`LookupParam`, the select-list one) return the internal error 2406 PARAMETER_PROBE_READ for a marked parameter; no 2406 means unused, and it is bound to `param-unused` (any value passes `CheckParamValues`). No text scan of the SQL.

## 2026-11-19 Unknown leading word is an error (#139, track A; STMT-18, STMT-19)

- **Lists as data**: the skipped-keyword list of each dialect is the `skippedStatements` row of `Dialects` in src/core/dialect.ts (DLCT-1, #144; the shared part in dialect-types.ts); the parsed words and the hint stay in src/parser/statement-keywords.ts. Beyond the spec's list the skipped sets also hold harmless real keywords (VALUES, TABLE, SAVEPOINT, RELEASE, PREPARE, EXECUTE, MERGE, PRAGMA ...), so no valid statement becomes an error. Only the first word is checked; a `(` first token (parenthesised query) is still skipped.
- **Codes.** 1930 UNKNOWN_STATEMENT, 1931 UNKNOWN_STATEMENT_DID_YOU_MEAN. Suggestion = first known keyword one edit away (substitution, insertion, deletion, neighbour swap), words of 4+ letters only; a full edit-distance rule is too costly at type level (TLVL-4).
- **Side fix.** `ALTER TYPE IF EXISTS missing ADD VALUE ...` returned without stepping over the rest of the statement; it only worked because the tail was skipped as a statement. It now skips explicitly.

## 2026-11-19 Dialect facts named for rules (#124, track A; DLCT-4, DLCT-5)

- **DLCT-4.** Fact values no longer carry an engine name: `functionCatalog` and `operators` are `"typed"` (PostgreSQL: result types computed from the argument types) or `"affinity"` (SQLite: the data tables with storage-class results); no file outside `src/core/dialect.ts` compares a fact to `"sqlite"`/`"postgres"`. The name of "the other engine" in the other-dialect function error is derived from the `title` column (`OtherDialectTitleOf`), not written next to the condition.
- **DLCT-5.** The fact `typeNames` is now `declaredTypes` (`"named"`: a declared name is the type; `"affinity"`: it only decides an affinity key, `SqliteTypeKey`), so the type-name table is only reached through dialect.ts names. The cast, column-type and comparison rules stay single (`ResolveCastForDialect`, `DialectTypeName`, `ParseSqlType`), each reading that one fact. Not done: the PostgreSQL-named cast table (`ResolveCastFromShape`) is not rewritten as data over the type-name table; the SQLite path still bypasses it by affinity key. The Check line passes by the grep, but the rule's deeper intent (no rule written in one engine's names) is only partly met.

## 2026-11-19 SQLite example apps (#122, track A; RUN-25)

- **Two examples, same shape** as `examples/typed-postgres`: `examples/typed-sqlite-node` (`node:sqlite`) and `examples/typed-sqlite-better` (better-sqlite3). Migration modules (`migrations/*.do.*.js`) feed both the type chain (`exampleDb`) and a 20-line runtime runner (`src/migrate.ts`, `PRAGMA user_version` as the applied count); no migration library, since SQLite needs none.
- **Wiring.** `test:ci` runs `npm test` of each (build of the root package if `dist/` is missing, typecheck, `node --test`, prettier), which includes the example typecheck; `test:verbose` is unchanged (nothing needs a server).
- **Runtime import of `dbtyper`** goes through `dist/`, so the example `test` script builds the root once (`build:lib`); types resolve to sources through `paths`.
- **Found, not fixed:** on a table with `INTEGER PRIMARY KEY`, a bare `rowid` result column is named after the key at runtime (`id`) but typed `rowid`. The examples alias it (`rowid as rid`). Also `node:sqlite` rows have a null prototype.

## 2026-11-18 PostgreSQL function catalog, JSON and regex operators, data-modifying CTEs (#91, track A; PGT-23…PGT-34; one function requirement removed)

- **Catalog as data, like SQLite's (#76).** `PostgresFunctions` (src/parser/postgres-functions.ts): one row per function,
  `[result, nulls]`, a third item `"aggregate"` (valid before OVER / FILTER) or `"window"` (needs OVER). The dialect row
  `functionCatalog` is now `"postgres" | "sqlite"` (was `"builtin"`); `ResolvePgFunctionCall` is the PostgreSQL path of
  `ResolveFunctionCall` and `ResolveWindowFunction`. Result codes `arg`, `arg2` (`date_trunc`), `common` (`greatest`,
  numeric widening), `first-value` (`coalesce`), `sum`/`avg` per argument type (PGT-27), `array-of-arg`, `text[]`; the
  null rules are those of SQLite's catalog (`IsResultNullable`, exported). Arity errors (FN-5, FN-7…FN-10, FN-12, FN-24)
  are data too (since batch G a column of the row: `ArityRules` in src/parser/function-catalog.ts, which holds the shared grammar and the one resolver's helpers). `array_length`, `array_append`, `array_prepend`, `unnest` (FN-19…FN-21, own
  error codes) are rows too (#116 batch G: result codes `array-length` … `unnest`). This is what fixes the
  3619 that #76 left on `current_timestamp` and `replace(...)` in a PostgreSQL chain.
- **PGT-34.** `PostgresSqliteOnlyFunctions` (hint table, mirror of `SqlitePgOnlyFunctions`): `Unknown function: ifnull.
ifnull() is SQLite-only; use coalesce(a, b)`, code 3619 (FN-1).
- **Old "no OVER on functions" requirement removed (was FN 14).** An aggregate with OVER is typed (PGT-33); any other name with OVER is 3619. The test
  `select-unknown-window-function` became `fn-1-unknown-window-function`; code 2402 is `OBSOLETE_2402_…`.
- **Call syntax.** `extract(field FROM x)` (field becomes a string argument), `position(a IN b)`, `substring(s FROM a FOR b)`,
  `trim(BOTH x FROM s)`: `ParseCallArgs`. `left(` / `right(` are identifiers in the lexer when `(` follows (PostgreSQL
  chains only). `interval '1 day'`, `date '…'` typed literals are casts. A function call may now be the left operand of
  arithmetic (`now() - interval '1 day'`, `count(*) - 1`; it was a parse error). `timestamp ± interval`, `timestamp -
timestamp` (interval), `date ± integer`, `date - date` (integer): `PgDatetimeArithmetic`.
- **Operators.** `SIMILAR TO` (keyword `similar`; dialect phrase row `similar to`), `?` as an operator (a parameter `?` is
  still PARAM-5; the lexer yields a key token only in PostgreSQL chains), `->` / `#>` give the operand's json type
  (nullable), `->>` / `#>>` nullable text, `@> <@ ? ?| ?&` boolean (nullable when an operand is, for json operands; array
  `@>` stays non-null as before). `LIMIT ALL` (phrase row `limit all`), `DISTINCT ON (…)`: parsed before FROM and
  resolved against the FROM scope (`DistinctOnError`), unknown columns give 2300 "in DISTINCT ON"; the rule that the
  ORDER BY starts with the same expressions is not checked.
- **PGT-25.** Constraint names given with `CONSTRAINT name` while a CREATE TABLE is parsed travel in the database state
  (`pendingConstraints`) and end in the table's `constraints: { names }`; `ALTER TABLE ADD|DROP CONSTRAINT name` update
  them. `ON CONFLICT ON CONSTRAINT n` accepts those and the default names `<table>_pkey`, `<table>_<col>_key` (not
  checked against the table's keys); anything else is the new error `UNKNOWN_CONSTRAINT` (2220). `OVERRIDING {SYSTEM|USER}
VALUE` after the column list: a `GENERATED ALWAYS AS IDENTITY` column is `generated: true, identity: true` in the
  facts (the column state `gen` is `"identity"`); it is writable only with OVERRIDING (3512 otherwise); stored generated
  columns are never writable.
- **PGT-26.** `WITH x AS (INSERT | UPDATE | DELETE … [RETURNING …])`: the statement's own parser runs with `cteDml` in the
  state and its finisher accepts `)` instead of `;`; the CTE has the RETURNING columns (none without). Dialect fact
  `dmlInCte` (SQLite: still the 1101 error). The main statement after the WITH must be a SELECT.
- **PGT-32 FROM.** `unnest(array)` and `generate_series(a, b[, step])` are FROM items (`ParseFromFunction`): the call is
  resolved by the expression parser in the scope of the items before it (`JOIN unnest(t.tags) AS x(v)`); the column is
  named by the column alias, else the alias, else the function name. Comma joins in FROM do not exist in this parser
  (as before), so use `CROSS JOIN`.
- **Not done / limits.** Function
  parameter types (now the `params` column of the rows) got no new rows (PGT-17's area).
- **Cost.** Existing tests 8.52M -> 8.70M instantiations (+2.1%), the stress config 10.93M -> 10.98M (+0.5%); the new
  test adds 1.23M.

## 2026-11-18 Parameter widenings and PostgreSQL DDL (#88, track A; PGT-17..21; one schema requirement removed)

- **PGT-17**: only the timestamp rows were new in `PostgresParamTypeMap` (`Date | string` for `timestamp[tz]` and the long
  names); `bigint`/`numeric` (#79) and `json[b]` (`JsonValue` in both maps) were already there.
- **ADD COLUMN in PostgreSQL** now uses the CREATE TABLE column parser (as SQLite did): the full definition is accepted
  (DEFAULT, NOT NULL, identity, REFERENCES, ...), and `, <next action>` may follow. The SQLite-only restrictions (no
  PRIMARY KEY/UNIQUE, NOT NULL needs DEFAULT, statement ends) are gated by `DialectFact<Db, "ddl">`. A missing type is
  still 1607.
- **Identity columns**: `GENERATED ALWAYS | BY DEFAULT AS IDENTITY [(options)]` is NOT NULL; ALWAYS is `generated`
  (not insertable; PGT-25's OVERRIDING is not done), BY DEFAULT is optional in INSERT. `DEFERRABLE`, `NOT DEFERRABLE`,
  `INITIALLY ...` are skipped in column and table constraints.
- **ALTER TABLE**: `SET DEFAULT` / `DROP DEFAULT` change the `default` fact; `ADD [CONSTRAINT n] PRIMARY KEY (cols)` marks
  the columns NOT NULL; other constraints and `DROP CONSTRAINT`, `ENABLE|DISABLE|FORCE ROW LEVEL SECURITY`, `OWNER TO`,
  `ALTER COLUMN ... ADD GENERATED / DROP IDENTITY` are skipped (a dropped primary key keeps NOT NULL: not tracked).
  `TYPE t USING expr` and `SET DATA TYPE` work.
- **Root fix**: `SET NOT NULL`, `DROP NOT NULL` and an added primary key only set the `nullability` fact (read by INSERT);
  SELECT reads the column's own type, so they changed nothing. `JsqlTableReplaceColumnNullability` now also sets
  `nullable` on the column type, and `ALTER COLUMN TYPE` keeps NOT NULL.
- **Views**: `CREATE OR REPLACE VIEW` (replaces a view, not a table) and `CREATE MATERIALIZED VIEW ... [WITH [NO] DATA]`
  are views; `DROP MATERIALIZED VIEW` is `DROP VIEW`. `with` ends a FROM item (it cannot be an alias).
- **Skip list (PGT-21)** was already the behaviour of unknown statements; the new test pins it.
- **#47 repro** (`alter table t add primary key (id); select 1 as x;`) is a test.
- Cost: test config 9,115,079 -> 9,330,083 instantiations (`tsgo --singleThreaded`), the new test file included.

## 2026-11-18 One long statement: recursion shapes (#105, track A; bug)

- **Select list.** `MergeStringRecords` (parse-select.ts) forces the record's properties each step (the ForceProps shape
  of #48); lazy layers failed with TS2589 at about 50 items. 170+ items (1,000+ tokens) now pass; 350 still do (the
  merge is quadratic in keys, so about 400 items hit the 5M-instantiation limit).
- **AND / OR chains.** The parser no longer builds a left-nested tree (depth = operators; TS2589 at ~40, TS2321 on
  structural checks). Operands are collected tail-recursively in chunks of 16, each chunk and then the chunk list is
  balanced into a tree of the same `and`/`or` nodes (depth log2 n). AND/OR are associative for typing, so results and
  first-error order are unchanged. A plain growing tuple was quadratic in instantiations (TS2589 at ~240 operators) and
  a cons list is itself deeper than the depth limit, hence the chunks. 400 comparisons (1,600 tokens) pass, 600 do not.
- **Joins** already passed at 1,000 tokens (130 joins); the test pins it.
- **Cost.** Existing tests 9.96M -> 10.49M instantiations (+5%); the new test adds 7.7M (18.2M in all).

## 2026-11-18 SQLite function catalog and PostgreSQL-only syntax (#76, track A; SQLT-44…SQLT-53)

- **Catalog as data.** `SqliteFunctions` (src/parser/sqlite-functions.ts) has one row per function: `[result, nulls]`
  (`[…, "window"]` for functions that need OVER); `max/1` and `min/1` are the aggregate rows, chosen by argument count.
  The dialect row `functionCatalog` ("builtin" | "sqlite") picks the path in `ResolveFunctionCall` and
  `ResolveWindowFunction`; the PostgreSQL path is the old code under the new names `ResolveBuiltinFunctionCall` /
  `ResolveBuiltinWindowFunction`. Null rules per CORE-2 are names in the row (`args`, `all` for coalesce/ifnull, `tail`
  for iif, `lag`, `null`, `non-null`). Common type of arguments: equal types stay, numbers widen to real, else `any`.
  `typeof` is a new type name of the SQLite type map (the literal union of storage class names), non-null.
- **Parameters.** Rows added to `FunctionArgTypes` (`instr`, `unicode`) and to `PeerTypedFunctions` (`ifnull`, `max`,
  `min`); the table is shared by both dialects because a name has one argument type.
- **SQLT-52.** A name outside the table is 3619; a PostgreSQL function with a SQLite replacement (table
  `SqlitePgOnlyFunctions`) gets the hint in the message: `Unknown function: now. now() is PostgreSQL-only; use datetime('now') or CURRENT_TIMESTAMP`.
  The 3619 code is kept because FN-1 names it; DSEL-7 codes are for syntax.
- **CURRENT_DATE/TIME/TIMESTAMP** are operands of the expression parser (a `function_call` without parentheses) and
  select-list items; in a PostgreSQL chain they are the unknown-function error until the PostgreSQL catalog (PGT)
  types them. `replace`, `extension` are accepted as names (`NonReservedWords`); `grant`, `lateral`, `extension` became
  keywords so that their phrases can be matched.
- **Window clause.** In a SQLite chain `OVER ()` and frames (`ROWS|RANGE|GROUPS …`) are accepted (frame skipped), and
  `FILTER (WHERE …)` after an aggregate is parsed; the PostgreSQL window grammar (FN-11) is unchanged: the new code only
  runs where PostgreSQL had an error (`CloseWindowOrError`). The FILTER and OVER contents are not resolved (as before).
  A window-only function without OVER is 3620. Aggregate detection for GROUP BY (`KnownAggregateName`) knows `total`,
  `group_concat`, `string_agg`, `json_group_*` and treats `min`/`max` with 2+ arguments as scalar.
- **SQLT-53.** One-word and phrase constructs are `DialectPhrases` rows (`array [`, `[ ]`, `ilike`, `@>`, `<@`, `&&`,
  `lateral`, `create type|schema|extension`, `grant`, `conflict on constraint`, `fetch first|next`). Parser-context
  ones use `DbDialectOnlyError<Db, construct>` (the state's dialect, like `DialectFact`): `ANY/ALL/SOME` after a
  comparison, `DISTINCT ON`, `DELETE … USING`, PostgreSQL-only type names in column types and `CAST` (`PgOnlyTypeNames`
  rows: timestamptz, timestamp/time with time zone, jsonb, uuid, bytea). `DISTINCT ON` is checked by the parser because
  a parse error right after `DISTINCT` hid the token-stream error. A bug fixed on the way: a phrase head with no
  matching phrase (`create table …`) made `MatchDialectPhrase` `never`, which matched the destructuring and gave a
  union of all errors; guarded in parser-monad.ts.
- **Cost.** Existing tests 7.95M -> 8.05M instantiations (+1.2%); the new tests add 0.39M (8.43M in all).

## 2026-11-18 SQLite DDL and names (#70, track A; SQLT-18…SQLT-29)

- **One flag, `ddl`, in the `Dialects` row** gates every SQLite DDL rule through `DialectFact<Db, "ddl">`; no parser says
  `if sqlite`. A PostgreSQL chain pays at most one conditional per statement or constraint keyword.
- **Schemas (SQLT-25/26).** A SQLite chain starts with `main` (the default schema, whatever the config says) and
  `temp`. `main.t` / `temp.t` are ordinary qualifiers; any other qualifier is the existing unknown-schema error.
  `UnqualifiedSchema<Db, Name>` (jsql-utils) is the one place that asks "temp first, then main"; every FROM / INSERT /
  UPDATE / DELETE / DROP / ALTER site uses it instead of `Db["defaultSchema"]`. `CREATE TEMP TABLE|VIEW` pass a `Temp`
  flag. `CREATE SCHEMA` is the SQLT-53 PostgreSQL-only error (hint "SQLite has no schemas"), `DROP SCHEMA` is 1915.
- **CREATE TABLE (SQLT-18/19).** Short `AS (…)`, `ON CONFLICT` after NOT NULL / UNIQUE / PRIMARY KEY (the type parser
  already swallows `NOT NULL`, so `ON` is also handled where a constraint is expected) and after table constraints,
  `ASC|DESC` after PRIMARY KEY, WITHOUT ROWID needs a PRIMARY KEY (1913). `DEFAULT CURRENT_*` is accepted for any column.
- **ALTER TABLE (SQLT-20/21).** ADD COLUMN in a SQLite chain reuses the CREATE TABLE column parser (`ColumnCtx.alter`):
  the definition ends at `;`; PRIMARY KEY / UNIQUE (1914), NOT NULL without DEFAULT (1914) are errors. `RENAME TO` moves
  the table (both dialects). `ALTER COLUMN`, `ADD CONSTRAINT|PRIMARY KEY|UNIQUE|FOREIGN KEY|CHECK` are phrase rows
  (`pg-alter-column`, `pg-add-constraint`): the PostgreSQL-only error of DSEL-5.
- **Statements (SQLT-22/23/24).** `CREATE VIEW [IF NOT EXISTS] v (cols) AS` (column list reuses the CTE one);
  `CREATE TRIGGER` is skipped to the `END` that does not close a `CASE`; other unknown statements were already skipped.
  `CREATE VIRTUAL TABLE`, `ATTACH`, `DETACH` are 1916.
- **Names (SQLT-27/28/29).** In a SQLite chain the lexer lower-cases quoted identifiers too (`"x"`, `` `x` ``, `[x]`;
  `[…]` stays brackets when empty or holding `,` `'` or a leading digit, so `text[]` and `array[1, 2]` keep SQLT-53) and
  an identifier written with capitals carries `written`; a column reference and an `AS` alias use it as the result key.
  Adjacent string literals are not concatenated; `X'…'` is a blob literal (`blob: true` on the string token and AST).
  Not done: the expression-text key (`count(*)`); parsers cannot read the source text (the monad hides it), and the
  bare-column-with-aggregate query of the SQLT-28 Check is rejected by the GROUP BY rule.
- **Fixed on the way.** INSERT … SELECT never checked its columns and returned `never` (the Db was lost, so a rebuild
  migration could not continue): the select is parsed after its keyword and compared by the select's `order`.
- **Cost.** Existing tests (test config, without the four new files) 8.43M → 9.57M instantiations; the PostgreSQL path
  is about +1.5%, the SQLite tests double (1.06M → 2.06M, not yet attributed). New tests add 0.9M.

## 2026-11-18 SQLite type names, affinity, keys and rowid (#67, track A; SQLT-6…SQLT-17)

- **Dialect facts for parsers come from the database state, not from the monad.** The monad checker lets parsers read
  the monad only through `PeekToken`/`SkipToken`, so `Syntax` is unreachable in them. A SQLite chain's database state
  carries `dialect: "sqlite"` (`JsqlDatabaseShape.dialect`, set in `InitialDatabase`, kept by `FlattenedJsqlDatabase`);
  `DialectFact<Db, Fact>` (src/core/dialect.ts) reads a row of the `Dialects` table, and a state without the field is
  PostgreSQL (unchanged behaviour and cost). New rows: `typeNames` ("named" | "affinity"), `pkImpliesNotNull`,
  `rowidTables`, `typelessColumns`. No parser file says `if sqlite`.
- **A declared type becomes its affinity key** (`SqliteTypeKey`, data in dialect.ts): `integer | real | text | numeric |
blob`, plus `boolean` (SQLT-9: the type map says `number`, `bigint` in big-integer mode, and comparisons already
  give `boolean`), `any` (no type or `ANY`, SQLT-10) and text for DATE/DATETIME/TIMESTAMP/TIME/JSON (SQLT-8). The shape
  type names are keys of `SqliteTypeMap` (extended with numeric, boolean, any, bigint). `CAST(x AS t)` is mapped to the
  same key when the AST is built (`CastTypeParts`), so `ResolveCastFromShape` is unchanged.
- **Columns remember what SQLite decides at the end of the table.** `ColumnDef` got `pk` (`single`/`composite`) and the
  declared type name; `ParseSqliteTableEnd` reads the table options (`STRICT`, `WITHOUT ROWID`), checks STRICT type
  names (1910), then sets NOT NULL for primary keys of STRICT/WITHOUT ROWID tables and for the rowid alias (a single
  column declared exactly `integer`, also optional in INSERT through the `default` fact). `ParseSqlType` returns the
  declared name only when asked (`KeepDeclared`), to keep it out of column types.
- **rowid** (`rowid`/`oid`/`_rowid_`): a SQLite table with a rowid has `rowid_table: true` (`JsqlCreateRowidTable`,
  also for CREATE TABLE AS). FROM items of SELECT/UPDATE/DELETE expose the names through `TableScopeColumns` (a
  real column of that name wins); the shapes carry `pseudo: true`, which `VisibleColumnsOf` drops from `*` and `t.*`.
  INSERT does not see them.
- **Codes.** 1910 `STRICT_TABLE_TYPE_NOT_ALLOWED`, 1911 `AUTOINCREMENT_NEEDS_INTEGER_PRIMARY_KEY`, 1912
  `EXPECTED_TABLE_OPTION_IN_CREATE_TABLE`. SERIAL (SQLT-17) is the 1900 other-dialect error (construct `pg-serial`,
  hint "Use INTEGER PRIMARY KEY").
- **Cost.** Check of the existing tests +1.8% instantiations (7.31M → 7.44M); the new SQLite tests add 0.25M.
  Statement-loop depth is limited (60/500-statement tests): keep the PostgreSQL path free of extra alias layers.

## 2026-11-18 Parameter types from the expression parser (#99, track A; CORE-6, CORE-7)

- **Replaces the token scan** of #57 (`InferSqlParams`, infer-param-types.ts is gone). The parser itself gives a
  parameter its type; no second copy of the SQL rules.
- **How (src/core/param-probe.ts).** The statement is parsed with each given parameter bound to a probe
  (`SqlParamProbe`, type `"param-probe"`). The first position that can type a probe returns the error
  `ParamProbeFound<key, type>` (an ordinary parser error with a payload, so every parser already propagates it);
  `DeriveQueryParams` binds that type and parses again, until no probe is found. A probe left over, or one that
  only meets other parameters, is CORE-7 (2405). The parser's own error stops the loop and is the result.
  Cost: one extra parse per parameter that is typed this way (test config 4.70M -> 4.97M instantiations with the new tests).
- **Where positions type a probe.** `ParamProbeAt` in `ResolveExpressionAST` (resolve-expression-params.ts): operands
  that share a type (comparison, arithmetic (numeric peer only), LIKE / `~`, BETWEEN, IN list; the peer is the first
  operand that is not a parameter and resolves to a type; a literal counts, so `:x + 1` is an integer), `CAST` and `::`,
  function arguments (table `FunctionArgTypes` in function-param-types.ts; `coalesce`, `nullif`, `greatest`, `least`
  follow their other arguments). `ValidateMutationValueForColumn` (INSERT VALUES, UPDATE SET, DO UPDATE SET) gives the
  column's type, nullable kept. `LIMIT` / `OFFSET` give integer. Comparison-like positions give a non-null type.
- **INSERT without a column list** is parsed: the columns are all columns of the table in declaration order.
- **Behaviour changes.** `:x + 1` is no longer CORE-7 (test renamed core-6-param-next-to-literal). A value given
  for a key that the SQL never uses is now CORE-7 for that key (it has no position). An unqualified column shared by
  several tables is the parser's ambiguity error, not "first match".
- **Not typed (CORE-7):** arithmetic functions (`abs(:x)`), a parameter next to `NULL`, `ORDER BY :x`, a bare select item.

## 2026-11-18 SQLite drivers on track A: dialect, parameter forms, ?NNN (#65 track-A part; DSEL-1, SQLT-3, SQLT-4, SQLT-30)

- `SqliteDriverConfig` declares `dialect: "sqlite"` and `syntax: "question-params" | "named-params"`. `indexed-params`
  is PostgreSQL's `$1`, so it is not a SQLite form; `dollar-strings` neither.
- The lexer reads `@name` and `$name` (named, like `:name`) and `?NNN` (numbered, like `$n`) only when the chain's
  `Syntax` has `dialect:sqlite` (and `named-params` / `question-params`); under PostgreSQL `@` stays an operator and
  `$name` keeps its old meaning. Bare names bind objects (SQLT-30), so no new parameter kind was needed.
- Rows are typed from `SqliteTypeMap` by the shape's type name (integer, real, text, blob): SQLT-3/SQLT-4 Checks run
  in test/dialects/sqlt-30-\*.test-d.ts. The declared-type to affinity mapping is the SQLT type-names issue (#67).
- The better-sqlite3 adapter no longer retries a failed bind: `usesNumberedParams(sql)` scans the text (outside string
  literals, quoted names, comments) and an array is bound as `{1: …, 2: …}` exactly when the SQL has `?NNN`.

## 2026-11-18 Set operations, USING/NATURAL, any ON, recursive CTEs, DO NOTHING (#60, track A; CORE-8..12, CORE-20)

- **Set operations** (`ParseSelectCompound`): one SELECT arm, then a left-associative tail of `UNION|INTERSECT|EXCEPT [ALL|DISTINCT]`.
  Arms are matched by position, but select results are unordered records, so a result now carries `order`
  (the output names as a tuple, built from the select list; `select *` / `t.*` use a union-to-tuple of the column
  names, declaration order in practice). `MergeSetOperation` (set-operation-types.ts) takes the first arm's names, the common
  type (same type: left's `arg`; numeric classes widen smallint < integer < bigint < numeric < real < double;
  a `NULL` arm yields the other type nullable) and nullable if either side is. Errors 3408 (count), 3409 (types).
  An `ORDER BY`/`LIMIT` after the last arm is parsed by that arm (against its own scope), not the whole compound.
- **USING / NATURAL**: scope entries got an optional `hidden` column union (parser-scope.ts). The right table's
  shared columns are hidden from unqualified lookup and from `alias.*`; the left column carries the merged
  nullability (inner/left: left; right: right; full: nullable only if both are). `a.id`/`b.id` stay valid.
  A `USING` column missing on either side is 3411. `NATURAL` with no common column is a cross join.
- **ON** is `ParseWhereExpression` (clause name "JOIN ON"). Code 2506 (the old join-on type mismatch) is retired and never reused; a
  type mismatch is now 2500 like in WHERE.
- **Duplicate output names** (CORE-11, 3410) are checked from the same `order` tuple, so `a.*, b.*` with a shared
  name is also rejected. RETURNING lists are not checked yet.
- **WITH RECURSIVE**: `ParseCteBody` parses `non-recursive UNION [ALL] recursive`; the recursive arm sees the CTE under
  its own name with the first arm's columns, and the CTE's final columns are the merged result. `WITH name (cols)`
  renames by position. A CTE now sees earlier CTEs (`ParseSelectExpression` got a `CteBase` argument).
- **ON CONFLICT DO NOTHING** accepts an optional target; no assigned columns; RETURNING is unchanged.
- Unaliased expressions in multi-item select lists still need `AS`, also in union arms.

## 2026-11-18 Parameter types come from the SQL (#57, track A; CORE-6, CORE-7; four parameter requirements removed)

- **What replaced the value-derived types.** `InferParamsFromValues`, `TsTypeToSqlType` and `ParamNullable<V>` (#39,
  e594dec) are gone. The values now only say which parameters are given and are checked at the call site; the types
  come from `InferSqlParams` (src/core/infer-param-types.ts). `ParamNullable` differed from CORE-6: nullability
  followed the passed value, now it follows the SQL (`T | null` only for a nullable column of INSERT / UPDATE SET).
- **How.** A token-level scan of the statement (the lexer without the parser monad), not the expression parser: the
  parser resolves and discards its AST in one pass and has no channel to return what it inferred for a parameter,
  and threading one through ~12 parser files is a different, larger change. The scan knows the tables named after
  FROM / JOIN / UPDATE / INTO (alias, schema-qualified) and derives a type from: `column <op> :p` / `:p <op> column`
  (comparison, `LIKE`, `~`, arithmetic on a numeric column), `IN (…)`, `BETWEEN`, `INSERT … (cols) VALUES (…)`,
  `SET c = :p`, `CAST(:p AS t)`, `:p::t`, `LIMIT`/`OFFSET`. The derived shapes are handed to the parser as its
  `Params`, so its own checks (2500, 2507) stay and cannot fail for a derived parameter.
- **Limits (CORE-7 asks for a CAST).** Function arguments (`lower(:x)`), a parameter next to a literal or a
  function result, subqueries' own scopes (the scan merges all tables of the text; an ambiguous unqualified column
  takes the first), `INSERT` without a column list, `VALUES` rows other than flat parameter cells. Each is a
  compile error naming the parameter, never a widened type (P-11); more positions are added as scan rules.
- **Codes.** 2405 `CANNOT_INFER_PARAMETER_TYPE` (message as in CORE-7), 2509 `INCOMPATIBLE_PARAMETER_VALUE_TYPE`
  (a value not assignable to the driver type map's TS type of the derived SQL type; reported on the statement
  argument like the other query errors).
- **Params shape.** Named: a record by name of the given keys only (a missing one keeps 2400); positional: a tuple
  as long as the given array (a missing one keeps 2404). `?` and `$n` are both `$n` in the scan.

## 2026-11-18 Result nullability and shapes (#54, track A; CORE-2..5, CORE-13, CORE-14, DML-13, FN-24)

- **Operator nullability in one place.** `ResolveExpressionAST` wraps every resolver in `ApplyOperandNullability`
  (resolve-expression-params.ts): for the kinds listed in `NullPropagatingOperands` (arithmetic, comparison, AND/OR/NOT,
  casts, BETWEEN, LIKE, IN list, ANY/ALL/SOME, custom operators) the result is `Nullable` when any operand
  resolves nullable. Operands are re-resolved, which is a type-alias cache hit, not a second evaluation.
  Null-aware forms (`IS [NOT] NULL`, `EXISTS`) are not in the list, so they stay non-null.
- **Functions.** `ResolveFunctionCall` wraps the old per-function table (now `ResolveFunctionCallBase`): `count`
  non-null; `sum/avg/min/max` always nullable; `coalesce` takes the first non-`NULL`-literal argument's type and
  is non-null when any argument is; every other function is nullable when any argument is. `lag`/`lead` are
  nullable unless a non-null default is given. `sum`/`avg` still return `numeric` (per-dialect types are PGT-27/SQLT-47).
- **CASE** is nullable when any THEN/ELSE branch is (a `NULL` literal branch included); a scalar subquery is
  always nullable (CORE-4).
- **`NULL` alone** is `SqlNull`, and the TS conversion maps it to `null` (CORE-5).
- **No-row statements** (CORE-13, CORE-Q1 option A): `query` of INSERT/UPDATE/DELETE without RETURNING (and DDL)
  is typed `[]`. The internal "no rows" signal is still error 3501 from `SqlSelectResult`; only `stream` reports it.
- **Unmapped types** (CORE-14): `ApplySqlToTsConversion` returns error 3506 naming the first result column type
  that is not a key of the driver's type map; `CheckSqlValid` reports it on the statement. Exempt: `null`, `enum`,
  and the user's own type names (`UserTypeNamesOf<Db>`, enums). `PostgresTypeMap` got explicit `unknown` rows for
  `bytea`, `inet`, `cidr`, `interval`, `tsvector`, `tsquery` so today's results stay; precise types belong to the PGT issues.
- **Not done here:** CORE-1 (PRIMARY KEY makes a column NOT NULL) needs the column/table constraint parser of
  CORE-15 (#63); split out as a remainder issue.

## 2026-11-18 CREATE TABLE constraints, DEFAULT checks, generated columns, DROP VIEW, CREATE TABLE AS (#63, track A; CORE-15..19, DML-4, STMT-16; two schema requirements removed)

- **One constraint loop in the existing parser.** After the column type, `ParseColumnConstraints` reads constraints in any
  order (NOT NULL, NULL, DEFAULT, PRIMARY KEY, UNIQUE, CHECK, REFERENCES, COLLATE, GENERATED ALWAYS AS, each with an
  optional `CONSTRAINT name`) until `,` or `)`. Table constraints (PRIMARY KEY, UNIQUE, CHECK, FOREIGN KEY) are read in
  the same body loop. A column is the tuple `[name, type, notNull, hasDefault, generated]`; a PRIMARY KEY (inline or
  table-level, CORE-1) sets `notNull` and the type's `nullable: false`. Facts are built inline in `OneCol` (an alias
  `ColumnFacts<...>` made type-checking 2-4x slower on chains of NOT NULL tables).
- **Monad linearity.** The monad checker forbids reading one monad twice after a skip, and forbids helper aliases for
  look-ahead, so each constraint keyword has its own small parser entered AT the keyword (`ColumnNotNull`,
  `ColumnPrimaryKey`, ...), and two-token look-ahead is `SkipToken<T> extends infer R1` then `PeekToken<R1>`.
- **DEFAULT is typed like an INSERT value (CORE-16).** The default expression goes through `ParseExpressionAST` /
  `ResolveExpressionAST` with no columns and no parameters in scope, and is compared with `SameComparisonClass`; a
  mismatch is 2507 naming the column. `NULL` fits any column. `CURRENT_TIMESTAMP` / `CURRENT_DATE` / `CURRENT_TIME` are
  handled in the DEFAULT parser (the expression parser has no such keywords). An unknown function (3619) is accepted
  unchecked: function catalogs belong to the dialect issues (PGT-18, SQLT-19). An unknown column inside a function call
  keeps the old 5001 "Expected `)` after function name in DEFAULT" (SCHEMA-15). Codes 5200-5204 are removed with the removed schema requirement.
- **REFERENCES (CORE-17).** The target table must exist (2200 / 2214 with context REFERENCES) and a named target column
  must exist (2300); a self reference is accepted and its columns are not checked (the table is not built yet). The
  referenced column is not required to be a key. Actions (`ON DELETE|UPDATE`, `MATCH`) are skipped.
- **Generated columns (CORE-18).** `generated: true` fact; INSERT column list, UPDATE SET and ON CONFLICT DO UPDATE SET
  naming one is 3512; a NOT NULL generated column is omittable in INSERT (DML-4). The expression is not typed.
  `GENERATED ... AS IDENTITY` (PGT-6) and SQLite's short `AS (...)` (SQLT-18) are left to the dialect issues.
- **CREATE TABLE AS (CORE-19)** reuses `ParseSelectExpression`; every output column is made nullable. **DROP VIEW**
  is `parse-drop-view.ts` (3511 missing, 3510 targets a table; CASCADE/RESTRICT accepted).
- **COLLATE** ends the type-word scan (`CollectSqlTypeWords`), so `text COLLATE "C"` is the type `text`.
- **STMT-16:** the 500-statement migration compiles as is; test added.

## 2026-11-18 PostgreSQL scalar type map (#79, track A; PGT-1..11, PGT-35)

- **The map is what `postgres` returns by default** (src/postgres/postgres-type-map.ts, data only, no alias layer in the
  parser): `int8`/`numeric`/`decimal` and `count(*)` are `string`; dates and timestamps `Date`; `time`, `interval`, `inet`,
  `cidr`, `macaddr`, `money`, `xml`, `tsvector`, `tsquery`, `bit` `string`; `bytea` `Uint8Array`; `json`/`jsonb` the exported
  `JsonValue`. This replaces the explicit `unknown` rows of #54 (CORE-14). Aliases are still folded by `NormalizeSqlTypeName`.
- **PGT-3: the driver parsers of #43 are removed** (base commit 6b587ab): dbtyper never touches `sql.options.parsers`.
- **PGT-4**: `PostgresDriverConfig<Bigint>`, switched by `postgresSqlDriver({ sql, bigint: true })` (overload), mirrors the
  SQLite config; it is type-level only: the user's client must parse int8 to BigInt itself.
- **Parameters**: `PostgresParamTypeMap` (the existing `paramTypes` field) keeps `bigint`/`numeric`/`decimal` values accepting
  `string | number | bigint`, so existing inserts keep compiling; the other PGT-17 widenings stay with the params issue.
- **Not done / notes**: PGT-35 was later run against a real PostgreSQL in 7a48e96 (feat/a-pgt35, opt-in `DBTYPER_PG_URL`), with the README note; the
  recursive `JsonValue` is compared by assignability in tests (the invariant check is too deep). Cost: +0.03% instantiations
  (9.825M -> 9.828M); the new type test adds 0.13M.

## 2026-11-18 Dialect seam in the type-level parser (#51, track A; DSEL-1, DSEL-3, DSEL-5…DSEL-8, DSEL-11)

- **Where the dialect lives.** `DriverConfig["dialect"]` (`"postgres" | "sqlite"`), declared by the driver's
  type-level config; no separate setting. `sqlMigrations` rejects a driver without exactly one dialect (DSEL-8).
- **How it reaches the parser.** As one flag (`dialect:postgres` / `dialect:sqlite`) added to the lexer `Syntax`
  union by `ParserSyntaxOf<Config>`. Every parser already carries `Syntax` in the parser monad, so no parser
  signature changed and the ~25 parser files stay dialect-free.
- **Data, not conditions.** All dialect facts are rows in `src/core/dialect.ts`: `Dialects` (one row per engine:
  title, other-dialect error, built-in default schema), `DialectOnlyConstructs` (one row per one-engine construct:
  owner, name, hint) and `DialectPhrases` (keyword phrases that are such a construct). Later issues (SQLT-53 list,
  SQLite names and types, PostgreSQL catalogs) add rows; `DialectOnlyError<Syntax, Construct>` is the one question
  code asks.
- **Where the check runs.** In the token stream, not in the parsers: the lexer tags one-token constructs (`$1`,
  dollar strings, backticks), the parser monad matches keyword phrases (`::`, `INSERT OR …`, `REPLACE INTO`) on
  their first word (lookahead only for phrase heads, so ordinary tokens pay one union check). The first error is
  recorded in the monad, the token is still read normally, and the end-of-text token carries the error to
  `ApplyStatements`, which reports it before any parser error (root cause first). Rejected: returning error tokens
  from the lexer (parsers do not propagate them, STMT-Q3); gating in each parser (scattered, misses `::` in DDL);
  exposing the monad's state to parsers (the monad checker allows only `PeekToken`/`SkipToken` to read it).
  Constructs that need parser context (type names, `DISTINCT ON`) call `DialectOnlyError` in their parser.
- **Codes.** 1900 `POSTGRES_ONLY_SYNTAX`, 1901 `SQLITE_ONLY_SYNTAX` (range 1900–1999, other-dialect syntax; DSEL-7).
- **Dialect-neutral parsing.** Without a dialect flag (low-level tests that build `CreateParserMonad`/
  `ApplyStatements` directly) nothing is gated; `sqlMigrations` never parses without one.
- **`ParamsDriverConfig`** rebuilds the config instead of intersecting `syntax`: a driver whose syntax is only
  parameter styles (SQLite) made the intersection `never` for a call without parameters.
- **SQLite default schema.** A SQLite chain starts with its default schema present (SQLT-25's "no create schema");
  naming it `main`/`temp` is left to the SQLite names issue.

## 2026-11-18 SQLite parameters, operators, joins and DML (#73, track A; SQLT-30…SQLT-43)

- **Dialect rows** (src/core/dialect.ts), no `if sqlite` in a parser: `operators` ("sqlite" = `||` TEXT for any operands, `->`
  TEXT, `->>` any/nullable, from the data table `SqliteOperators` next to `SqliteFunctions`), `isOperand` (`IS [NOT] value`
  and `IS [NOT] DISTINCT FROM`, null-safe, never NULL), `globRegexp` (`GLOB`, `REGEXP`), `limitComma` (`LIMIT m, n`). Existing
  facts reused: `typeNames: "affinity"` now also decides that a CAST gives the affinity's type (any value, boolean included)
  and that a literal with `.`/exponent is REAL and arithmetic with a REAL operand is REAL (bigint mode shows it).
- **Parameter values (SQLT-32).** `DriverConfig.paramTypes` (optional) is the TS type per SQL type that a VALUE may have; the
  SQLite config sets `SqliteParamTypeMap` (integer position: `number | bigint`, no boolean/Date/object). Postgres has none, so
  its values are still checked against `scalarTypes`. Mixing `?` and `:n` is the existing lexer error 1007; `:a`/`@a`/`$a` were
  already one key; disagreeing types are 2500.
- **Expressions.** New AST kind `is_cmp`. Postfix `NOT LIKE/GLOB/REGEXP/IN/BETWEEN` is the negated positive form (also for
  PostgreSQL); the unparenthesized column DEFAULT parses with `noPostfixNot` so `DEFAULT 18 NOT NULL` still ends the
  expression (the monad cannot un-skip a token). `ESCAPE x` is parsed and dropped. `GLOB`/`REGEXP` are plain identifiers
  in the token stream (no new keywords). `REGEXP` is allowed only when `Db["functions"]` has `regexp`.
- **INSERT.** `[OR action]` after INSERT/UPDATE, `REPLACE INTO` as a statement head, `DEFAULT VALUES`, conflict target
  `WHERE`, any number of chained `ON CONFLICT` clauses (only the last DO UPDATE's column list is kept in the result),
  `RETURNING` after DO UPDATE with `*` meaning the target's columns (no `excluded`). INSERT sees the rowid names: the target
  scope and column list use `TableScopeColumns`; the no-column-list default stays the real columns. (#67 leftover.)
- **UPDATE … FROM.** SET values are parsed first (kept as `pending`) and resolved after FROM/WHERE scope exists, so they may
  name FROM sources; FROM reuses the SELECT FROM/JOIN parser (`ParseFromJoinScope`), so joins work.
- **Not changed (already met).** RIGHT/FULL joins and their nullability, DML in a CTE/subquery (1101/1102 syntax errors),
  `FETCH FIRST` and `DELETE … USING` (1900), non-STRICT value checks (2507).
- **Codes.** 2510 `COLUMN_TYPE_MISMATCH` ("column `name` is TEXT", SQLite chains; PostgreSQL keeps 2507), 1917 `REGEXP_NEEDS_FUNCTION`, 1918 `EXPECTED_CONFLICT_ACTION_AFTER_OR`, 1226 `EXPECTED_VALUES_AFTER_DEFAULT_IN_INSERT`,
  5008 `EXPECTED_FROM_AFTER_IS_DISTINCT`, 5009 `EXPECTED_LIKE_IN_OR_BETWEEN_AFTER_NOT`.
- **Cost.** SQLite test files before this issue 2,791,410 instantiations, same files after 2,803,379 (+0.4%); the three new
  test files add ~1.5M by themselves (whole `tsconfig.test.json`: 9.18M → 11.96M).

## SQLT-28: result key as written (#101, track A)

- **Source text for parsers.** Parsers cannot read the query text (monad checker: only `PeekToken`/`SkipToken`).
  In a SQLite chain (`dialect:sqlite` in `Syntax`) the monad adds `from`, the text a token was read from, to every
  token it holds; a parser reads two tokens with `PeekToken` (start and end of an expression) and `SourceSpan`
  subtracts them. Other dialects get no `from`: zero cost. Rejected: a mark stack in the monad (needs new monad
  primitives and changes the checker's contract); printing the AST back (second copy of the SQL syntax, loses spacing).
- **Facts.** `exprKeys` ("name" | "text") and `groupByRule` (SQLite allows bare columns with an aggregate) are rows
  of `Dialects`. An item without alias that is not a column or `*` keeps its text in `key`, used only for naming.
- **Limits.** Leading comments inside the span stay in the key; SQLite itself keeps the text too. An implicit alias
  without `AS` is not parsed by the select list (existing behaviour).

## 2026-11-18 Arrays, enums, domains, unmapped types (#82, track A; PGT-12..15, PGT-22; four type requirements removed)

- **Enum columns are shapes `{ type: "enum", arg: [name, schema] }`**, resolved when the column type is parsed
  (`ResolveUserType` in parse-sql-type-words.ts: the table's schema, then the default schema, then any schema). The
  labels are NOT copied into the shape: `JsqlEnumLabelUnion` reads them from the chain when a result or parameter is
  typed, so `ALTER TYPE ... ADD VALUE` changes the union (PGT-13). `SqlTypeShapeToTs`/`ApplySqlToTsConversion` take the
  chain as an extra argument; the old "user type names are not unmapped" exemption is gone.
- **Domains** are `{ kind: "domain", base, notNull }` in the schema's `types` (src/parser/parse-create-domain.ts); a
  column of a domain gets the base shape, NOT NULL when the domain says so (not for arrays of it). DEFAULT/CHECK are skipped.
  `DROP DOMAIN` and `ALTER DOMAIN` are still skipped statements; not done.
- **Arrays** nest per dimension in `SqlTypeShapeToTs`; an unmapped element type is CORE-14 (the check already recursed).
- **PGT-14** lives in src/parser/parse-enum-checks.ts, called from `=`/`<>`/..., `IN`, `BETWEEN`, simple `CASE` and
  INSERT/UPDATE assignment (the literal's AST is needed, shapes alone cannot tell a label). Codes: VALUE_NOT_IN_ENUM 2511
  "'x' is not a value of enum mood"; INCOMPATIBLE_VALUE_FOR_ENUM 2512 "Incompatible value for enum mood" (number,
  boolean, another enum). A non-literal text operand is accepted. Casts `'x'::mood` give the enum shape; the label of a
  cast literal is not checked. Parameters compared with or assigned to an enum are typed as the label union.
- **CORE-14 message** now ends with "; select it with a cast, e.g. `::text`" (PGT-15 hint).
- **Not done**: see "Comparison classes" (#85) for the leftovers of this entry; they are done there.
- Cost: instantiations of the full test typecheck 9.828M -> about 10.5M including the new test file (0.13M-0.2M).
- **CORE-14 hint per dialect** (#107): the cast spelling is the `castHint` row of `Dialects` (`::text` / `CAST(x AS TEXT)`); message 3506 takes it as its second argument. SQLite `->` is a `["text", "null"]` row (SQLT-36).

## 2026-11-18 Comparison classes, untyped string literals (#85, track A; EXPR-26, PGT-16, DML-16, TYPE-15)

- **Classes are data** in src/core/comparison-classes.ts: `ComparisonClassOfType` (type name -> class; unknown names are
  "unknown"), `StringLiteralClasses` (the classes a literal fits besides text: uuid, datetime, enums), `EnumClass`
  (`enum:schema.name`, one class per enum). `SameComparisonClass<L, R, LAst?, RAst?>` takes the operands' ASTs: a
  non-blob string literal is compatible with a `StringLiteralClasses` class. interval, inet and json[b] are class
  "unknown" and take it anyway. Callers that have the AST pass it: `=`..., `BETWEEN`, `IN` (either side), simple CASE,
  CASE results (the AST of the first non-null branch is carried: the CASE keeps its type, EXPR-20), INSERT/UPDATE values
  and a column DEFAULT. Set operations and INSERT..SELECT have no literal, so no AST.
- **Enum vs another class is 2500 / 2504 / 2507 now** (the enum is a class), so INCOMPATIBLE_VALUE_FOR_ENUM (2512) is
  removed. src/parser/parse-enum-checks.ts only does the label check (2511) for a literal; a text column against an
  enum is an incompatible comparison (PostgreSQL has no `text = enum` either).
- **Leftovers of #82 done**: `COALESCE` / `NULLIF` / `GREATEST` / `LEAST` over an enum check literal arguments
  (`EnumPeerCheck`, row `PeerCheckedFunctions`); `IN` with a literal on the left; the label of a cast literal
  (`'x'::mood`, `CAST('x' AS mood)`, `'x'::app.status`: a dotted cast type is kept as `schema.name`, `app.` + `status`);
  `schema.enum` in column types (`ParseSqlType` reads `ident . ident` in a "named"-types dialect and looks the type up
  in that schema).
- **Not done**: the label check of a literal in a CASE result (`case when .. then 'bad' else enum_col end`) and
  of enum-typed function arguments other than the four above.
- Cost (`--singleThreaded`): tsconfig.test.json 8.838M -> 9.010M (includes the new test file), stress 10.855M -> 10.884M.

- **Lexer errors from every position (#117).** The monad's token read (`ReadToken`, src/lexer/parser-monad.ts) turns a
  lexer error into an end-of-text token carrying it, so no parser handles it; `ApplyStatements` reports it before any
  parser error. Checked with probes for ORDER BY, GROUP BY, LIMIT, subquery, JOIN ON, CTE, function args, CASE, UPDATE,
  DELETE, ON CONFLICT, RETURNING, INSERT ... SELECT and the three tests `lexer-error-in-*` (WHERE, INSERT VALUES,
  CREATE TABLE DEFAULT): all return 1002. No parser change was needed after batch A; only the tests and the comment.

## #118: empty OVER () and window frames are one shared rule

PostgreSQL accepts `OVER ()` and `ROWS|RANGE|GROUPS` frames exactly like SQLite, so the `windowFrames` dialect fact (SQLT-51) is removed and `CloseWindowOrError` (parse-function-call.ts) accepts them in every dialect. PGT-3 Check now runs through the typed `query`.

## #138: PostgreSQL starts with `public` (SCHEMA-27, SCHEMA-28)

The dialect row field `defaultSchemaExists` (boolean) became `initialSchemas` ("public" | "main"): the schemas a new chain starts with. PostgreSQL's initial database is `{ defaultSchema: DS, schemas: { public } }` also when `defaultSchema` names another schema (that one is still created by a migration, SCHEMA-3). `create schema public;` needed no new code: the existing "schema already exists" error (3200) applies, and `if not exists` is the existing no-op. No new error code.

## 2026-11-19 A bound parameter is a peer; CORE-7 for `:a = :b` waits (#145, track A; CORE-6, CORE-7)

`PeerOperandType` no longer skips parameter operands: one that resolves to a real type (bound in an earlier round) is a peer, so `c0 = :p0 and :p0 = :p1` types `:p1`. The CORE-7 error for operands that are all untyped parameters is now `ParamUnresolved` (CORE-7 plus a marker); `CollectParamProbes` lets a probe found next to it win, so `:p0 = :p1 and c0 = :p0` works too. The retry loop turns a surviving marker into the plain CORE-7 error. No new error code.

## 2026-11-20 Review #175, batch 2: expressions and parameters (track A)

- **Dialect facts are data, not a two-valued switch (DLCT-2, DLCT-4).** `numberTyping`, `operators` and the two-valued `functionCatalog` are gone. `functionCatalog` is now the dialect's function data (`rows`, `hints`, `anyType`, `unlikeTypes`, `sum`, `numericOrder`) and the catalog types take that record (`C extends FunctionCatalogFacts`), so `CatalogDialect`, `FunctionRowsOf`, `FunctionHintsOf` are gone; `operatorRows` is the operator table itself (`{}` for PostgreSQL); `numericOrder` (widest first) and `numberLiterals` carry the number rules; `booleanType` the type of a condition. `declaredTypes` ("named" / "affinity") stays: it governs one rule (how a written type name is read) in dialect-types.ts and parse-sql-type-words.ts.
- **One numeric hierarchy (#153).** `numericOrder` of the dialect row serves arithmetic (`ArithmeticResult`) and the common type of function arguments (`Common2`); "is it a number" is the class `numeric` of comparison-classes.ts everywhere (the lists in function-catalog-result.ts and resolve-expression-params.ts are gone). PostgreSQL number literals: a fraction or exponent is `numeric`, an integer beyond int4 `bigint` (`IsBigIntegerLiteral`: by length, a digit compare only for 10-digit literals).
- **SQLite has no boolean type (#161, SQLT-9).** A BOOLEAN column's type key is `integer`; every expression result of type `boolean` is turned into the dialect's `booleanType` at the one exit of `ResolveExpressionAST` (`DialectResult` in `ApplyOperandNullability`), so no SQLite shape is ever `boolean` and the class table needs no dialect. Conditions (WHERE, AND / OR / NOT, CASE WHEN) accept `booleanType` (`IsConditionType`).
- **Parameters typed where an operator fails (#164).** A parameter operand of `||`, of AND / OR / NOT, of WHEN and as a whole WHERE condition is typed in the branch that used to give the error (text; the dialect's boolean), so the happy path costs nothing. `neg(param)` counts as a parameter operand of the enclosing operator (`ParamOperandProbeKey`).
- **A parameter tested for NULL accepts null (CORE-6).** `IS [NOT] NULL` over a parameter that another position has typed non-null re-binds it nullable (`NullTestedParam`): one more round of the loop, only for such statements.
- **Array casts (#163).** The cast parser appends one `"[]"` part per dimension; `SqlCastTypeNorm` keeps it as a suffix and `ResolveCastForDialect` / `CastTargetShape` give an array of the element cast. A parameter as the array of ANY / ALL is an array of the left operand's type.

## 2026-11-20 SELECT review batch (#175 batch 3, track A)

- **#152.** `MarkJoinNullable` tells the new side of a join from the old one by the FROM items only (`FromItemsOnly`): the CTE definition `p` in the scope no longer makes the joined `p` count as old.
- **#160.** ORDER BY / LIMIT / OFFSET / FETCH after a set operation belong to the whole compound (`ParseCompoundTrailing`): they see only its output names. Right arms are parsed with `Trailing = false`; a first arm that has its own clause before `UNION` is the new error 3416. `WITH RECURSIVE` bodies use the same trailing parser.
- **#168.** `select id, from t` is 1007; `AS` without a name is 1114 (`ParseOptionalAs` returns the error). SEL-2 (new): the `AS` of an output alias may be left out; a bare word after an item is its alias, except `WITH` (`WITH [NO] DATA`).
- **Comma FROM list** is 1115 at the comma (`ParseJoinChain`), not an unknown column later.
- **SEL-39.** `WHERE`, `GROUP BY`, `HAVING`, `ORDER BY`, `LIMIT`, `OFFSET`, `FETCH` work without FROM; any other token after the list is still 1106.
- **SEL-28 (new).** A GROUP BY key that is a bare output alias is that item's expression, if no FROM column has the name.
- **count(DISTINCT x)** (`ParseAggregateArgs`, parse-function-call.ts): `DISTINCT` before the arguments of count, sum, avg, min, max, total, group_concat, string_agg, array_agg is skipped; the result type is the same. `DISTINCT *` is 1007. No catalog row changed.
- **Select list cost.** The accumulator is a union of `[name, type]` entries turned into a record once (`EntriesToRecord`), not a record merged per item (`MergeStringRecords` is gone). 320 items: 3.76M -> 3.0M instantiations net; still not linear (the item tuple), see #175.
- **Not done:** the PostgreSQL grouped-primary-key rule of SEL-27 needs the primary key in the table shape (jsql-*, CREATE/ALTER TABLE: other batches).

## 2026-11-20 INDEXED BY and SQLite index names (#206 item 1, track A; SQLT-73, SQLT-74)

- **Where the names live.** An index name is a member of `indexes` (a string union) of its table's data, not a schema-level map: DROP TABLE drops it, RENAME keeps it, and `INDEXED BY` asks only the table it follows. `DROP INDEX` finds the table by one mapped lookup over the schemas. Only the dialect fact `trackedIndexes` (SQLite) parses CREATE/DROP INDEX (src/parser/parse-index.ts); PostgreSQL still skips them.
- **One alias parser.** The hint is read by `ParseAlias` (an optional `IndexHint` argument: the table name and its index names), before a bare alias (`indexed` followed by `by`, `not` followed by `indexed`) and after the alias, before the row's tail (`SET` of UPDATE). FROM tables, CTEs (no indexes: 2221), UPDATE and DELETE targets pass it; other places pass nothing and pay one check. PostgreSQL: the `sqlite-indexed-by` construct row (1901).
- **New code** 1122 `EXPECTED_INDEX_NAME_AFTER_INDEXED_BY` (not in the spec).

## 2026-11-20 WITH before INSERT / UPDATE / DELETE, VALUES CTEs (#206 item 3, track A; DML-21, SEL-21, SEL-40)

- **One CTE parser.** A statement starting with `WITH` goes to `ParseWithStatement` (parse-select-cte.ts), the same CTE-list reader as `WITH … SELECT`, with a `Top` flag: only a top-level WITH list may go on with INSERT / REPLACE / UPDATE / DELETE (in a subquery it stays 1100). The DML parsers take the CTEs as one more scope argument (`Ctes`), merged as the outer layer of the target's scope, so the target (looked up in the schema, never in the scope) wins over a CTE of the same name.
- **CTE definitions in a DML scope** are entries with `schema: "__cte__"`, as in SELECT. They are visible by name only: an unqualified column never resolves to one (`CteDefinitionColumns`, scope-unqualified-helpers.ts), `RETURNING *` lists `FromItemsOnly`, and a subquery's FROM sees the CTE definitions of its outer scope (`CteDefsOnly<OuterScope>`, parse-select.ts) — which is how the subqueries of WHERE, SET and RETURNING find them. (A subquery of a plain `WITH … SELECT`'s WHERE did not see the CTEs until #211.)
- **INSERT … SELECT** now applies DML-4 (3300) and reads `ON CONFLICT` / `RETURNING` after the SELECT (`ParseInsertOptionalTail`), as the DML-21 Check requires for `WITH … INSERT … SELECT … RETURNING` and "checked exactly as without WITH"; this resolves DML-Q3 towards B (SPEC-Q sent). The two CORE-13 integration tests now give `users.id` the default the spec's Check table has.
- **VALUES body (SEL-40)**, parse-values-cte.ts: cells are expressions resolved without FROM; parameter cells first (a column's first parameter gets its first typed cell's type, all columns collected in one round; parameters and NULL only: `ParamUnresolved`, CORE-7); then the rows fold with `MergeSetOperation` (`Op` "VALUES"), so the common type and 3409 are UNION ALL's. New codes 1123 `EXPECTED_OPEN_PAREN_IN_VALUES`, 1124 `EXPECTED_COMMA_OR_CLOSE_PAREN_IN_VALUES_ROW` (not in the spec), 3417 `VALUES_ROW_LENGTH_MISMATCH` (spec).

## 2026-11-20 Stress type-check split in two (#215, track A)

- **Why.** The single stress config (`tsconfig.test-stress.json`, now removed) needed 6.7 GB reported by `tsc --extendedDiagnostics` (9.3 GB max RSS) and 101.3M instantiations; a GitHub ubuntu runner has about 7 GB.
- **What.** `typecheck:stress` runs `typecheck:stress:1` (`tsconfig.test-stress-1.json`: four heavy files, listed by name) and `typecheck:stress:2` (`tsconfig.test-stress-2.json`: every other `test/stress` file, by exclusion, so a new stress file needs no config change) one after the other in the same job (`typecheck:full` is unchanged). Half 1: 51.0M instantiations, 3.37 GB used, max RSS 4.6 GB. Half 2: 50.8M, 3.53 GB used, max RSS 4.7 GB. If a half grows past about 4 GB used, move the heaviest file of it into a third config.
- **Per-file cost** (each file alone, TS 7.0.2: instantiations / max RSS; the base cost of about 0.35 GB RSS is in each): params-150-parameters-postgres 22.26M / 1.8 GB, params-150-parameters-sqlite 21.09M / 1.7 GB, grouped-select-320-items 13.89M / 1.5 GB, chain-repeated-ddl-postgres 7.96M / 1.3 GB, select-list-320-items 7.80M / 1.2 GB, sqlt-105-long-statement 7.69M / 1.0 GB, migration-too-many-statements 5.30M / 0.8 GB, migration-500-statements 4.93M / 0.7 GB, chain-200-applies-60-tables 4.08M / 0.9 GB, chain-repeated-ddl-sqlite 3.77M / 0.9 GB, params-limit-sqlite 1.70M, params-limit-postgres 1.29M, params-30-parameters 1.02M, create-table-200-default-columns 0.92M, wide-table-300 0.80M, rename-column-mass 0.69M, wide-table-150-not-null-default 0.66M, migration-60-statements 0.50M, sqlt-102-long-chain 0.45M, chain-short-deep-state 0.41M. The files share instantiations (the sum, 104M, is more than the 101M of one run).

## 2026-12-01 Dynamic-query idioms pinned, no behaviour change (#218, track A)

- **What.** `test/dialects/dynamic-queries-218.test-d.ts` pins what the SQL-only idioms (optional filter, `any(:ids)` / `json_each(:ids)`, `CASE` sort, optional limit) type today; `docs/DYNAMIC-QUERIES.md` lists the working ones and the gaps. No `src/` change: the gaps (NULL test through a cast, `coalesce(:p, …)` and `limit coalesce(:limit, …)` rejecting `null`, no literal-union type for a CASE sort parameter) are new behaviour and wait for a spec decision.
- **Research (outside).** The field's biggest gap is typed dynamic queries: sqlx [#875](https://github.com/launchbadge/sqlx/issues/875), sqlx [#291](https://github.com/launchbadge/sqlx/issues/291), sqlc [#3414](https://github.com/sqlc-dev/sqlc/issues/3414), sqlc [#2061](https://github.com/sqlc-dev/sqlc/issues/2061), pgtyped [#170](https://github.com/adelsz/pgtyped/issues/170). The SQL-only idioms above are what those threads recommend; dbtyper already types the optional filter (CORE-6), which pgtyped/sqlc need `sqlc.narg` or casts for.

## 2026-12-01 Editor-speed benchmark (#219, track A; P-12)

- **What.** `npm run bench:editor` (scripts/bench-editor.ts, scripts/bench-editor-clients.ts) writes the fixture of `test/bench/editor-fixture*.ts` to `.logs/bench-editor` and prints one table. Fixture, per dialect (PostgreSQL, SQLite): 40 tables (10 core tables the queries use, 30 seeded ones), 200 migration files (40 CREATE TABLE + index, 121 ADD COLUMN, 16 RENAME COLUMN, 17 DROP COLUMN, 98 CREATE / DROP INDEX, 14 views, 13 data fixes), chained as `sqlMigrations(…).apply(m001)…apply(m200).database()`; a 30-line report query (CTE, 7 joins, GROUP BY, HAVING, a window function, two parameters) and 20 CRUD queries. Numbers: `tsc --extendedDiagnostics` with TS 7 (the project's tsc) and TS 6; hover (`quickinfo`) and completion (`completionInfo` after `rows[0]?.`) through TS 6 tsserver (its stdio protocol, what VS Code's built-in TypeScript runs) and the TS 7 language server (`tsc --lsp --stdio`): cold (fresh server, open, first request), warm (same request again), after an edit (one character typed into the SQL, then the request); median of 5. The same fixture with the schema as a declaration file is a second column per dialect (optimisation 1, measured).
- **Why generated, not committed.** 400 migration files would dominate every diff and grep; the generator is seeded, so every run writes the same files. Outside `test/**/*.test.ts` and the tsconfig includes (`.logs` is a dot directory), so `test:ci` never pays for it.
- **Why both servers.** TS 6 tsserver is what most editors run today; the project type-checks with TS 7, whose language server is ~3x faster here. Tools: [typescript-server-harness](https://github.com/microsoft/typescript-server-harness), [intellisense-analyzer](https://npmjs.com/package/intellisense-analyzer) (file-open only; we need per-request latency, so a 200-line client of our own).
- **Results (2026-12-01, median of 5, ms).** PostgreSQL / SQLite: tsserver 6 hover cold 4948 / 5905, after edit 4229 / 4855; completion after edit 4587 / 3876; peak RSS 1.5 / 1.7 GB. TS 7 LSP hover cold 1470 / 2355, after edit 1526 / 1995; completion after edit 2165 / 1824; RSS 0.9 / 1.0 GB. tsc 7: 6.2M / 6.9M instantiations, 0.8 / 0.9 GB. Warm (repeated request, no edit): ≤ 5 ms.
- **Where the time goes.** Every edit makes a new program and checker, so a keystroke anywhere re-runs the whole migration chain: "after edit" ≈ "cold". TS 6 trace (`--generateTrace`) of the PostgreSQL fixture: the chain is 3.3 s of ~5 s check; per statement kind (TS 6, ms): CREATE TABLE + index 30, CREATE VIEW 30, ADD COLUMN ~9 per column, RENAME COLUMN 11, DROP COLUMN 8, CREATE INDEX 3, DROP INDEX 2 (the per-statement floor). The cost per apply does not grow with the schema (no quadratic step). The report query: 446 ms (TS 6), ~420k instantiations (TS 7); its two parameters cost ~160k of them (no parameters: 568k vs 729k with the schema as .d.ts), ~130k for `:minOrders` in HAVING alone: each probe round of param-probe.ts re-parses the statement up to the next unbound parameter. CRUD queries: 15–110 ms each (TS 6).
- **Optimisations proposed (not implemented).** (1) Schema behind a declaration boundary: `tsc --declaration` of the schema module (or a referenced project read as .d.ts, or a dbtyper codegen step writing `schema.d.ts`) prints `db`'s type as a literal, and the editor never runs the chain. Measured: instantiations −81%, hover after edit 4229 → 702 ms (tsserver 6) and 1526 → 234 ms (TS 7), RSS −65%. A product choice (who writes the file, when it goes stale) → SPEC-Q. Prior art: Prisma generates types instead of inferring them ([Prisma blog](https://www.prisma.io/blog/why-prisma-orm-checks-types-faster-than-drizzle)); Redux Toolkit users cut IntelliSense time ~70% by hiding inferred API types behind a declared type ([reduxjs/redux-toolkit#3214](https://github.com/reduxjs/redux-toolkit/issues/3214)); drizzle users with hundreds of tables report multi-second completions ([Drizzle Discord](https://answeroverflow.com/m/1262435350933147669), drizzle#800, drizzle#437, kysely#867, kysely#2374). (2) Collect every parameter probe in one parse: the parser goes on past a found probe instead of returning, so a statement is parsed twice (probe, then bound) rather than once per parameter region; estimated −20…35% of a query with parameters in several clauses (−160k of 420k instantiations on the report query). (3) Cheaper ADD COLUMN / CREATE TABLE in the chain: they are 70% of the chain time (ADD COLUMN ~9 ms per column against a 2 ms floor); bringing ADD COLUMN to ~4 ms would take ~0.6 s (~18%) off the TS 6 chain; worth a trace of `parse-column-alter-end` and the table-record rewrite first.
- **Found on the way.** `PostgresSqlDriver` / `SqliteSqlDriver` annotations lose the driver config (#225); the fixture declares `SqlDriver<PostgresDriver>` as the examples do.

## 2026-12-01 Driver config carried by a phantom brand (#225, track A; RUN-20, DSEL-8)

`SqlDriver<Config>` did not use `Config` structurally, so `GetDriverConfig` inferred it only from a direct `SqlDriver<…>` reference; through the aliases `PostgresSqlDriver` / `SqliteSqlDriver` the config was lost (DSEL-8 error on every `sqlMigrations({ driver })`). Fix: an optional readonly `__config?: Config` property (never set at runtime). Alternatives: a `unique symbol` key (harder to write against, no benefit here), or making the aliases interfaces (does not help a direct `SqlDriver<C>` written by users). The phantom-parameter pattern is the usual workaround for unused type parameters being erased in structural typing: https://wnfs-wg.github.io/nest/interfaces/_internal_.Phantom.html , https://github.com/microsoft/TypeScript/issues/55691 . `DBMigrations` takes the driver as `SqlDriver<DriverConfig>` via one cast (the draft config is wider). Test: test/sqlite/run-20-driver-annotations.test-d.ts.

Follow-up (#225): both real SQLite drivers return `SqliteDriverConfig<_, true>` (one statement per text, #156), so `SqliteSqlDriver<Bigint, SingleStatement>` defaults `SingleStatement` to `true`; the examples annotate `SqliteSqlDriver`. With the brand, `SqlDriver<SqliteDriver>` (single = false) no longer accepts those drivers: the config is now checked, not erased.

## 2026-12-01 Kysely-adapter findings, non-literal SQL (#229, #230; RUN-51)

- **Findings re-verified on track A (ccf58d4), both dialects.** (1) nullable / `max(id)` / LEFT JOIN columns are nullable (already pinned by SEL-18, CORE-2…5 tests); (2) `db.query("insert … values ($1, $2, $3)", [1, 2, "t"])` type-checks and keeps per-position types: `[1]` for three parameters is an error (PARAM-13), `[1, 2, 3]` for a text column is 2509 (CORE-6), extra elements are accepted (PARAM-14, the spec decides; the issue's "extra values" is not an error); (4) PostgreSQL has `public` from the start (SCHEMA-27), no `create schema public`; (5) a repeated `:name` maps to one `$n` (test/runtime/kysely-229-repeated-named-param.test.ts), SQLite binds names natively.
- **RUN-51: code 2120 `SQL_NOT_STRING_LITERAL`** (2100 range, Validation/Statement; free on every branch, EREG-3). A plain `string` SQL (`string extends Stmt`) turns the `statement` parameter type into the error text; `queryUntyped` / `streamUntyped` take any string. Implemented as `RequireLiteralSql<Stmt>` in the true branch of the signature's conditional (sql-database.ts, sql-migrations.ts), NOT inside `CheckSqlValid`: an extra conditional layer inside `CheckSqlValid` (or a changed outer signature) made `GetApplyError` / `GetQueryError` hit TS2589 and swallowed `@ts-expect-error` of ~60 existing tests (the checker infers `D extends DataBase<infer Db, …>` through the method signatures). Template-literal types (`select ${string}`) are not plain `string` and still go through the parser. Prior art: kysely's `sql` tag and `sql.raw` mark non-literal SQL as an explicit opt-out ([kysely docs](https://kysely.dev/docs/recipes/raw-sql)); sqlc and pgtyped only accept SQL they can see statically. The error test lives in test/dialects (the integration `.error` files are held to a one-query form).

## 2026-12-01 Cheaper CREATE TABLE / ADD COLUMN in the migration chain (#227, track A; part)

- **Where the time went.** A profile per type alias (TS 6 patched to count instantiations and time per alias; the bench chain of #219, schema only) showed the DDL steps' time spread over three costs: the lexer (~30% of the chain, not DDL-specific), rebuilding the schema state per statement (~25%: table, `sets`, schema, database), and one hidden cost that instantiation counts do not show: TypeScript resolves the branch of a conditional type with `getConditionalFlowTypeOfType`, which walks up every enclosing true branch and, for each, resolves that conditional's check type the same way, so the work doubles with each level of true-branch nesting inside one alias. `ParseUnqualifiedSqlType` (every column type) was 11 levels deep: 0.95 ms per column type (TS 6) for ~250 instantiations.
- **What changed (no behaviour change).** (1) Deep chains on the DDL path are split into one alias per step (`ParseUnqualifiedSqlType` → `SqlTypeAfterName` → `SqlTypeAfterBase`; the NUMERIC / VARCHAR modifiers, `ResolveUserType`, ALTER TABLE ADD / DROP, the end of CREATE TABLE): a column type now costs half (TS 6 and TS 7), and the chain's flow-walk steps fell from 11.8M to 2.4M. (2) `ALTER TABLE … ADD COLUMN` builds the new table in one pass (`JsqlDbAddColumn`, src/core/jsql-add-column.ts) instead of three `ReplaceProp` rewrites of the table; its facts object is built from pairs (`JsqlColumnFactsOf`), as an object type written in a conditional keeps the parser state alive (#192: the first version of it multiplied the chain's instantiations by 10). (3) A schema keeps the `[name, relation]` pairs `sets` was built from in `sets_entries` (src/core/jsql-sets.ts), so changing one table no longer reads all pairs back out of `sets`. It is deliberately not a field of `JsqlSchemaShape` (see the file).
- **Tried and dropped.** A short list of recent changes folded into `sets` every 8 changes (O(1) per change instead of O(tables)): fewer instantiations, no measurable time (TS 7 per-ADD time hardly depends on the table count: 2.7 ms at 10 tables, 2.8 ms at 40). Skipping the dialect-phrase lookahead for phrases of the chain's own engine (`CREATE`/`ALTER`/`ADD`/`DROP` in PostgreSQL): any generic expression in `TokenDialectError` made TypeScript expand the conditional over all phrase heads when checking the declaration (+0.5…1.3M instantiations per program). Splitting `ReadToken` (the monad's token read): no measurable change, and it added 51k instantiations of declaration checking.
- **Result** (`npm run bench:editor`, PostgreSQL / SQLite, before → after; the machine was shared, so times move ±10%): TS 7 LSP hover after an edit 1453 → 1003 / 1324 → 1148 ms; tsserver 6 hover after an edit 3453 → 2752 / 4052 → 3184 ms; tsc 7 instantiations 6.32M → 5.74M / 6.98M → 6.19M. The chain alone (schema file only, tsc 7): 2.10M → 1.83M / 2.31M → 1.97M instantiations, ~−10% check time (interleaved medians); CREATE TABLE −24% per statement, ADD COLUMN about unchanged in time. tsconfig.test.json: 31.43M → 31.46M instantiations. The ≥30% chain-time target is not reached: what remains is the lexer (`SkipToken` / `ReadTokenFromString`, ~30% of the chain, shared with every query) and the per-statement state rebuild. Next steps: flatten the hot lexer and SELECT aliases the same way (deepest: `ParseCastKeywordOperand`, `MaximalIdentChain` 13 levels, `ParseCteBody` 12, `ParseOtherOpLoop` 11), and the schema-as-declaration option of #219.
- **Research.** Type-checking cost of schema-heavy libraries is a known pain: Kysely's "excessively deep types" recipe ([kysely.dev](https://kysely.dev/docs/recipes/excessively-deep-types)), drizzle users with hundreds of tables ([Drizzle Discord](https://answeroverflow.com/m/1262435350933147669)), Prisma's guidance on avoiding re-expansion of large schema types ([Prisma docs](https://www.prisma.io/docs/orm/more/help-and-troubleshooting/typescript-performance-optimization)). None names the true-branch nesting cost; it was found in TypeScript's checker (`getConditionalFlowTypeOfType`, `getImpliedConstraint`).

## 2026-12-02 Editor-speed budget gated in CI (#232, track A; LIM-20, LIM-19)

- **What.** `npm run bench:editor -- --check` (scripts/bench-editor-budget.ts) measures only the hover on the two dialect fixtures (no schema `.d.ts`, no completion, no tsc 6), prints the table and exits 1 past the LIM-20 budget: hover after an edit at most 2000 ms (TS 7 LSP) / 5000 ms (tsserver 6), peak RSS at most 1500 MB, median of 5. CI job `editor-budget` (own 20-minute timeout, `npm run bench:editor:check`) runs it and copies the table to the job summary. The laptop figures are the defaults in code and are not loosened.
- **Calibration.** A GitHub runner is about 1.9x slower than the laptop on CPU-bound work. `--calibrate` times a fixed type-level program (no dbtyper code; `tsgo` check, median of 3) and multiplies the TIME limits by `max(1, measured / REFERENCE_MS)`; REFERENCE_MS = 170 ms is the laptop value. First CI run (2026-12-01): reference 320 ms, factor 1.88; hover after edit 1520 / 1781 ms (TS 7, limit 3766) and 3614 / 4457 ms (TS 6, limit 9415), PostgreSQL / SQLite. The factor tracks the tsc 7 check time of the fixture (1.36 s laptop, 2.83 s CI), so it is a fair stand-in for runner speed; it cannot hide a regression of dbtyper itself because the reference program has no dbtyper code. Noise: a shared runner varies, so the margin of about 2x between measured and limit is kept.
- **Memory is not scaled, except tsserver 6.** The TS 7 server uses 0.9-1.0 GB on both machines. The tsserver 6 heap (V8, grows with what the machine allows) measured 1.3-1.4 GB on the laptop and 1.7-2.1 GB on the runner, so CI passes `--ts6-rss-mb 2500` for it alone (SPEC-Q LIM-20: "peak memory at most 1.5 GB" is for the laptop; on the CI runner tsserver 6 needs more. Options: A) a separate documented CI limit for tsserver 6 only, 2.5 GB; B) cap the heap with `--max-old-space-size`, which changes what users run; took A).
- **Research.** Shared-runner noise: [CodSpeed, benchmarks in CI without noise](https://codspeed.io/blog/benchmarks-in-ci-without-noise) (GitHub-hosted runners too noisy for tight gates), [Vuetify PR 749](https://github.com/vuetifyjs/0/pull/749) (host calibration removed there, replaced by a fixed host and per-benchmark reference; a reference cancels a uniform slowdown, which is why ours has no dbtyper code), [cbdr](https://github.com/asayers/cbdr) (compare in the same job).

## 2026-12-02 Per-query type cost (#231, track A)

- **Measured.** One more `db.query(...)` cost 19.4k instantiations (select with a positional parameter), 18.4k (left join, named parameter), 13.2k (insert returning) at ccf58d4, against 5.8k / 3.7k / about 5k on May `main` (f2821e4). Per first-parent commit (TS 6.0.3, 30 different queries per shape, schema cost subtracted; select+param / insert / select without parameters, in thousands): f2821e4 5.8 / 3.3 (errors) / 5.7; dialect seam b7b573b 6.5 / 6.0 / 6.3; nullability 0bbca79 7.2 / 6.1 / 7.1; parameter types from the SQL 55834ae 9.5 / 9.9 / 7.1; parameters from the expression parser e34f644 13.0 / 10.6 / 8.6; balanced AND / OR chains 5fecdf2 15.6 / 11.4 / 10.2; PostgreSQL operators and functions 66f282a 25.3 / 17.6 / 15.6; #179 primary key kept 9225629 29.0 / 16.0 / 18.2; fix/chain-2589 4cc18d4 17.8 / 11.4 / 12.3; narrowing 04252f9 18.5 / 11.9 / 12.9; dynamic queries 3bcb8a2 19.4 / 13.2 / 13.1.
- **Why (two causes).** (1) Parameters: every statement with parameters is parsed at least twice (the probe round, then the bound round, `Derive` in param-probe.ts); only the lexer is shared. (2) The larger one: a value bound by `infer` is instantiated again with the outer mapper at every use, when TypeScript thinks it "could contain type variables". An object literal type written inside a generic alias (`{ kind: "cmp"; left: L; right: R }`, `{ db: Db; params: Params; outerScope: Scope }`), a mapped type and a deferred reference always do. So every AST node was instantiated again at each parser level it was handed through (a leaf about 70 times per round), and with it everything it holds. The step at 66f282a was the same effect on the schema type (`Pick` / `ReplaceProp` layers walked per query), which 4cc18d4 removed for the schema only.
- **Fix, no behaviour change.** AST nodes, select items and the expression env are instances of interfaces (`AstCol<Parts, W>`, `ExprEnvOf<Db, Params, Scope>`, parse-expression-ast.ts): an interface instance whose arguments are final is final, and handing it on costs nothing. Rule for new code: a node built in a parser is an interface instance, and its arguments are type parameters; an alias call as an argument (`AstPositionalParam<Dec<…>>`) makes TypeScript defer the reference and it is instantiated again on every use (go through an alias, `AstPositionalParamAt`). Also: a plain name is answered before the chain of call / cast / operator tests (`ParseScalarExprUntypedFromIdent`); nodes without operands skip the parameter and nullability walks (`LeafAstKind`); the value check of positional parameters looks at the indexes only, not at the 30 array members (`ParamKeys`); `MaximalIdentChain` is split so that a plain name does not sit in 13 nested conditionals (check time only: 6.3 s to 5.85 s for 300 queries, the same instantiations; the #227 finding).
- **Result** (TS 6.0.3 / 7.0.2 give the same counts): 19.4k to 11.5k, 18.4k to 12.1k, 13.2k to 10.8k, without parameters 13.1k to 8.2k. 300 mixed queries: 5.28M to 3.63M instantiations; tsc 6 check 8.3–9.9 s to 5.9 s; tsc 7 2.8–3.0 s to 1.7 s, 635 MB to 443 MB. `tsconfig.test.json`: 31.61M to 22.72M instantiations, 3.13 GB to 2.13 GB, check 7.2–9.2 s to 5.2 s.
- **Guard.** `npm run bench:query` (scripts/bench-per-query.ts, fixture test/bench/per-query-cost.ts) prints the per-shape cost; test/infra/per-query-cost.test.ts fails when a shape goes over its budget (measured value plus about 10%).
- **Not done, with numbers.** (a) One pass for parameters: the bound round repeats about 7k of a 11.5k query; binding a probe where it is found and going on would save about a third of every query with parameters, but changes the order in which errors and probes meet, so it needs its own issue. (b) The expression env is still returned by every expression parser and bound by `infer`; it is always the env that went in, so the parsers could use their own parameter: about 700 instantiations per query with named parameters (the record of parameters is a mapped type and is walked each time). (c) The lexer is about 150 instantiations per token (2.8k of a 11.5k query) and deep (`ReadTokenFromString`); `ParseOtherOpLoop` (11 levels), `ParseCastKeywordOperand` and `ParseCteBody` are the next aliases to split for check time. (d) The columns record of a table (`FlattenedJsqlDatabase`) is mapped again when a column is resolved: about 250 per query.
- **Tool.** TypeScript does not say where instantiations come from. A copy of TypeScript 6's `_tsc.js` with a counter in `instantiateTypeWithAlias`, keyed by the declaration (alias, line) of the type being instantiated, found all of the above in minutes; `--generateTrace` did not. Background: [TypeScript wiki, Performance](https://github.com/microsoft/TypeScript/wiki/Performance) (interfaces over intersections; naming complex types).

## 2026-12-02 Files over 400 lines split (#233, track A)

- **What.** Pure moves, no type changed: parse-select.ts (560 to 285: `-set-op`, `-finish`), parse-select-resolve.ts (541: `-names`, `-user-types`), parse-expression-primary.ts (593: `-paren`), parse-expression-arith.ts (489: `-other-op`), parse-function-call.ts (472: `parse-window-spec.ts`), parse-sql-statement.ts (456: `-other`), parse-create-table.ts (428: `-pending`), sql-lexer.ts (463: `sql-lexer-read.ts`), dialect.ts (472: `dialect-lookup.ts`), jsql-utils.ts (689: `jsql-constraints.ts`, `jsql-type-refs.ts`), jsql-columns.ts (465: `jsql-columns-db.ts`). Parser files that were split are not re-exported from: their importers import from the new file, since the monad check (monad.invalidMonadUsageContext) does not follow an `export type { … } from` re-export of a type whose first parameter is the token state. dialect.ts and jsql-utils.ts keep re-exporting (their types take a database, not tokens), so their many importers did not change.
- **Cut lines.** Along the alias groups that already existed (one concern, whole alias families), never inside an alias, so no alias changed its nesting depth. tsconfig.test.json instantiations and `npm run bench:query` are unchanged (22,717,683 and 11461 / 15878 / 10835 / 8148 before and after).
- **Not split: src/dbtyper-error.ts (1992 lines then; 2032 on 2026-12-02, #281, still one registry).** It is one `errors` object (the registry, EREG-2 / EREG-3) read as text or as a value by scripts/gen-error-codes.ts, test/infra and the duplicate-code check that runs at import; cutting it by code range means a spread of several `as const` objects and a change to each of those. It is data, not logic; left for an issue of its own if the lead wants the rule applied to it.

## 2026-12-02 One pass for parameters (#234, track A)

- **Measured first.** The second parse is smaller than #231 estimated: a round ends at the first clause that types a parameter and the rest of the statement is skipped, so the probe round of `select … where id = $1 and id > 0` costs 3.3k of the 11.5k (29%), not 7k. That 29% is the most any design can win on this shape (24% on the left join with one named parameter, 27% on the three-parameter insert): the ≥ 25% target of the issue was out of reach for two of the three shapes before a line was written.
- **Why not "bind where found and go on" for every parameter.** A position that reads a parameter without typing it exists (`order by :p`, a bare `select :p`, the operand of `:a = :b`), and positions are resolved in parser order, not text order (the select list after WHERE). A parameter typed in WHERE and read anywhere else would be seen untyped by the other position in the same run, and the result would differ from the retry loop's. #228 hit the same wall from the other side (the probes went forward on the token stream, but a final round still re-parsed everything).
- **Design: only parameters the text names once.** A parameter with one occurrence in the SQL text is read by one position only, so nothing else in the statement depends on its type. Such a parameter starts as a probe marked `once` (`OnceProbes`, src/core/param-probe-once.ts). A clause whose value nothing later reads (WHERE / ON / HAVING, a cell of INSERT VALUES, a SET list, a bare parameter in LIMIT / OFFSET) that finds only `once` parameters checks itself again with them typed, until it finds no more: an error of the typed clause is reported as the retry loop would after its next round; a valid clause records the `[key, type]` pairs on the token stream and the parse goes on. When a run ends without an error, its recorded pairs are the parameter types (`DerivedInOnePass`: `types` for the value check, `parse` — the parameters the run was given, probes included — for the result, so `CheckSqlValid` and the result type read the same instantiation of `ApplyStatements`). Everything else is the retry loop unchanged: a parameter named twice, a parameter in the select list, a clause that finds a `once` and a plain parameter together (the clause fails with what it found first, and the loop binds it).
- **"Named once" is counted in the text** (`CountInText`): `:id`, `@id`, `$id`, `$1`, `?1`; a place where the name or number goes on (`:idx`, `$10`) is another parameter. A string, a comment or a cast `::id` that spells the parameter counts too, so the test can only err towards "more than once" (the old path). Where `?` is a parameter each `?` is one of its own; a text that mixes `?` and `?3` is not counted. This reads lexer flags (`question-params`), not a dialect name (DLCT-4).
- **Safety net.** A `once` parameter that no clause recorded (no position types it, or it stands only in a comment) restarts the derivation with plain probes: the pre-#234 loop, literally (`DeriveLeftovers`).
- **Proof of "no behaviour change".** `DeriveQueryParams<…, false>` runs the same code with plain probes only, which is the old algorithm. test/dialects/param-one-pass-234.test-d.ts derives 182 queries both ways (both dialects; every clause that goes on, subqueries, CTEs, set operations, multi-row INSERT, upsert, repeated and prefix-named parameters, unused and untypable parameters, errors before and after the parameter) and requires identical parameter types, error and result; 0 differ. The existing suite (parameter errors 2405, 2509, 2512, PARAM-13/14/20…25) passes unchanged.
- **Where the recorded pairs travel.** The token stream is the only state every parser hands on. A sixth slot cost every query ~100 instantiations (the slot is copied at each token read), so the pairs share the slot of the `?` counter (`ParserCounters`, an interface instance: final, handed on for free). check-monad allows one primitive that returns a new stream, so recording is a mode of `SkipToken` (`SkipToken<M, pairs>`: same token, same rest, pairs added) and reading goes through `PeekToken` (`SkipToken<M, "probes">` puts them on the token); the extra conditional in `SkipToken` costs 12…48 instantiations per query.
- **Result** (`npm run bench:query`, tsc 7 / tsc 6 agree to ±12): select + positional parameter 11,461 → 9,298 (−18.9%); left join + named parameter 15,878 → 12,856 (−19.0%); insert returning, three parameters 10,835 → 9,126 (−15.8%); select without parameters 8,148 → 8,177 (+0.4%). tsconfig.test.json, same files: 22,717,683 → 22,455,457 (with the new differential test: 25,350,288). Stress halves: 37.20M → 36.34M, 31.56M → 30.62M (params-150-parameters-postgres 11.88M → 10.97M). `bench:editor` (PostgreSQL / SQLite, tsc 7 instantiations): 5,419,196 → 5,333,370 / 5,867,277 → 5,782,354; with the schema as .d.ts 972,270 → 860,320 / 1,035,673 → 906,347 (−12%); hover after an edit, TS 7 LSP: 1182 → 946 / 1131 → 1103 ms (machine shared, ±10%).
- **(b) of the issue, the expression env bound by `infer`: measured, not done.** Replacing every `infer Env1 extends ExprParseEnv` by the parser's own `Env` (76 places, scripted) changes a query by −3…−6 instantiations: since #231 the env is an interface instance and binding it is free. What still costs on a query with named parameters (~320 of the left join shape) is that a record of parameters is a mapped type, which TypeScript never treats as final (`couldContainTypeVariables` is true for every mapped type), so the env that holds it is instantiated again where it is matched against an `infer` position; writing `unknown` at those positions saved 103 on the named shape and cost 54…77 on every query without named parameters. Left as it is. A real fix needs the named parameters in a final form (a tuple of types next to a tuple of names), which changes every lookup; its own issue if wanted.
- **What is left of the parameter cost** (select + positional: ~1.1k over the same query without parameters): the second check of the condition with the parameter typed (~550; it resolves the whole condition again, the operands without parameters included, because the resolver's cache is keyed by the parameter record), probing the operands (~280), the value check and the once test (~250).
- **Research.** Type-level SQL parsers hit the same ceiling and document it rather than measure it: [kuindji/typed-sql](https://github.com/kuindji/typed-sql) ("a tower of conditional types"; large queries fall back to `unknown`), [kuindji/sql-type-parser](https://github.com/kuindji/sql-type-parser), Kysely's [excessively deep types](https://kysely.dev/docs/recipes/excessively-deep-types). Tools that ask the database type each parameter once, per position, and a parameter used at several positions is where they differ or break: sqlc [#4110](https://github.com/sqlc-dev/sqlc/issues/4110) (a repeated named parameter), doltgresql [#2562](https://github.com/dolthub/doltgresql/pull/2562) (a parameter in incompatible positions is checked late). That is the same line this design draws: one occurrence is the cheap, safe case.

## 2026-12-02 Cheaper lexer per token, flatter aliases (#235, track A)

- **Measured first.** A token cost about 165 instantiations (a lexer-only probe: 200 fixture migrations of `bench:editor` read token by token through `SkipToken`, 4,600 tokens). Where it went: the character ladder of `ReadTokenFromString` (a space went through 11 tests, `,` `(` `)` through 13, `.` through 9), every word read character by character twice (split at the space, then a second pass to find the rest), the token tuple re-wrapped three times in `ReadToken`, and the dialect-phrase lookahead reading two more tokens after every phrase head (`create`, `alter`, `add`, `drop`, `insert`, `limit`, ...) even where no phrase can match.
- **What changed (no behaviour change).** (1) `ReadTokenFromString` tests a word, a space, `,` `(` `)` `;` and `.` first and the rest in `ReadTokenOther` / `ReadOperatorToken` (the character classes do not overlap, so order changes nothing). (2) A word is taken up to the next space once; a keyword followed by a space is that text as it is (keywords are ASCII letters and `_`) and becomes its key token directly; any other word is read character by character from that text only (`IdentChars`). (3) `ReadToken` binds the token once and builds the stream in `TokenBuffer`; the tag check is `Tag extends []`, the phrase-head check reads `Token["value"]` without `infer`. (4) Phrase lookahead reads a second word only after a head of a longer phrase (`LongPhraseHeads`) and a third only after the first two words of a three-word phrase (`ThreeWordPhraseStarts`); the word that goes into an error hint is read only for an error. (5) Aliases deeper than 8 conditional true branches were split (the #227 finding): `ParseCastKeywordOperand` 13, `ParseCteBody` 12, `ParseSelectAfterDistinct` 11 (`SelectFromClause`, `SelectAfterFromItems`), `ParseAnyAllSomeAfterOpPg` 11, `ParseOtherOpLoop` 11 (`ParseOperatorCall`), `ParseSelectWithCtes` 10, `ParseCallAfterName` 10 (`CallSuffixes`), `ParseWindowDefinitions` 10, `ResolveCaseSimpleArms` 9; none is deeper than 8 now. (6) test/dialects/param-one-pass-234.test-d.ts (182 queries derived twice) moved to test/stress (half 2).
- **Tried and dropped.** Testing for a space run before `SkipSpaces` (+2.6 per token: most single spaces are already dropped with the word before them). Reading the word and building the token in one loop (+17 per token: the extra parameters are handed on at every character). Two characters per step (−1 per token, but the check is against a union of 3,969 two-character templates).
- **Result.** Lexer probe 164.6 → 126 instantiations per token (−23%), tsc 6 check −12%. `npm run bench:query` (tsc 7 / tsc 6 agree ±12): select + positional parameter 9,299 → 8,696 (−6.5%), left join + named parameter 12,856 → 11,752 (−8.6%), insert returning 9,126 → 8,268 (−9.4%), select without parameters 8,177 → 7,580 (−7.3%). `bench:editor` (tsc 7 instantiations, PostgreSQL / SQLite): 5,333,420 → 4,904,727 / 5,782,353 → 5,306,355 (−8%); hover after an edit, TS 7 LSP, 3 runs on a machine at load 50: 2546 → 2078 / 2919 → 2482 ms. The PostgreSQL chain alone (schema file, tsc 6, interleaved medians): 1.76M → 1.64M instantiations, 7.72 → 7.31 s; 300 mixed queries: 3.00M → 2.85M, 13.0 → 11.3 s (same load). tsconfig.test.json: 25,350,155 → 20,886,629 instantiations (of which ~2.9M the moved test), 2.30 → 1.97 GB; stress half 1: 36.34M → 35.28M; half 2: 30.62M → 31.58M (with the moved test), 2.71 → 2.73 GB.
- **Research.** [TypeScript wiki, Performance](https://github.com/microsoft/TypeScript/wiki/Performance) (fewer, flatter conditional types; name sub-results); [Kysely, excessively deep types](https://kysely.dev/docs/recipes/excessively-deep-types); type-level parsers (kuindji/typed-sql, cited in #234) read text character by character and hit the same per-character cost; none take a keyword up to the next space in one step. The nesting cost is TypeScript's `getConditionalFlowTypeOfType` / substitution types (see #227).

## 2026-12-02 README comparison: TypeSQL (#238, track A)

- **Verified mechanism** (source and docs of [ismailkarsli/TypeSQL](https://github.com/ismailkarsli/TypeSQL), `@typesql/core` 9.2.1): types come from the type system. [Introduction, "How it works"](https://typesql.karsli.net/guide/introduction): "written in TypeScript's type system ... no generated file and no build step"; at runtime `sql("...")` only builds `{ text, values }`. There is no compiler plugin, transformer or fork. Its only "compilation" is the ordinary TypeScript check (`tsc`, or the editor), and that is what dbtyper needs too. So the owner's correction ("TypeSQL needs a compilation step") holds only in that sense, and then it is no difference from dbtyper: both are "just the compiler". The real differences are the TypeScript version and the schema source.
- **What "needs TS 7.1" means.** `typescript >=7.1.0-0` is a peer dependency of `@typesql/core` ([package.json](https://github.com/ismailkarsli/TypeSQL/blob/main/packages/core/package.json)); [limits](https://typesql.karsli.net/guide/limits) says "the native compiler (`7.1.0-beta` works)", and the editor completions use APIs new in 7.1 ([VS Code guide](https://typesql.karsli.net/guide/vscode)). Neither page gives the reason for the type-checking itself, so the README says only what is declared.
- **Schema.** A `DB` type: by hand, from Kysely/Drizzle/Prisma, `typesql introspect` (a live database, a generator), or [TypeScript migrations](https://typesql.karsli.net/guide/migrations) (`db.ddl("...")`, schema read with `SchemaOf<typeof m>`, no generation needed; directory mode with `typesql migrate` can also write a `db.ts`, using the TypeScript 7.1 API). The README row lists these, so the "needs" column is not read as "a generate step is required".
- **Fairness.** TypeSQL's own [comparison with Prisma TypedSQL](https://typesql.karsli.net/compared-to/prisma-typedsql) says "no generate step"; the README does not contradict it. It also names TypeSQL's MySQL/MariaDB support and the VS Code extension. Research for the choice (launch notes of the owner's research file) is not quoted here.

## 2026-12-02 `E'…'` strings in the lexer (#246, track A)

- **What.** A PostgreSQL chain reads `E'…'` / `e'…'` (no space before the quote) as one string where a backslash escapes the next character, as the run-time scanner (`sql-text-scanner.ts`) already did. A lexer fact `escapeStrings` (PostgreSQL true, SQLite false; DLCT-4), not a dialect-name test. The token's value decodes `\'`, `\\`, `''`, `\n` `\t` `\r` `\b` `\f`; any other escaped character (octal, `\x`, `\u`) is kept as the character after the backslash: the value only matters for literal comparisons (enum CHECKs), where such escapes do not occur in practice.
- **Source.** [PostgreSQL, String Constants With C-Style Escapes](https://www.postgresql.org/docs/current/sql-syntax-lexical.html#SQL-SYNTAX-STRINGS-ESCAPE). Found by the corpus-pg run (lemmy).

## 2026-12-02 `INSERT OR` is SQLite's only before a conflict action (#239, track A)

- **What.** The other-dialect phrase `insert or` (DSEL-6) became the three phrases `insert or abort|fail|rollback` (beside `insert or replace|ignore`), so `CREATE TRIGGER … AFTER INSERT OR UPDATE|DELETE|TRUNCATE` in a PostgreSQL chain is skipped (PGT-21) instead of failing the whole `apply` with 1901. Data rows in `src/core/dialect-constructs.ts` only.
- **Not chosen.** Turning the phrase detector off inside skipped statements: the detector reads tokens without statement context, and a skipped statement can still carry a real other-dialect construct the user should hear about. The narrower phrase fixes every corpus case (atuin, lemmy: 47 statements) without that change.

## 2026-12-02 `ALTER TABLE [IF EXISTS] ONLY t` (#241, track A)

- **What.** `ONLY` before the table name of ALTER TABLE is read and dropped: it only stops recursion to inheritance children ([PostgreSQL, ALTER TABLE](https://www.postgresql.org/docs/current/sql-altertable.html)), which dbtyper does not model, so the table changes as without it. pg_dump writes every constraint as `ALTER TABLE ONLY` (corpus-pg: supabase/auth, lemmy). In a SQLite chain the phrase `alter table only` is the other-dialect error 1900 (a data row `pg-alter-table-only`, DSEL-5).

## 2026-12-02 `CREATE VIEW v AS (SELECT …)` (#247, track A)

- **What.** A parenthesized query after `AS` is typed like the query without the parentheses, set operations included; one parser for it, `ParseParenQuery` (src/parser/parse-select-set-op.ts), now shared with the parenthesized statement of #157. PostgreSQL accepts the form ([CREATE VIEW](https://www.postgresql.org/docs/current/sql-createview.html): the query is any `select_with_parens`); SQLite rejects it (`near "(": syntax error`, checked on better-sqlite3), so there it is the other-dialect error 1900 (data row `pg-paren-view-query`, DSEL-5). Found by corpus-pg (lemmy, 4 views).
- **Not covered.** `AS (WITH … SELECT …)`: the parenthesized-query parser reads `SELECT` only, as for #157 (done in #281).

## 2026-12-02 `sqlite_master` / `sqlite_schema` as built-in tables (#255, track A)

- **What.** A new dialect fact `systemTables` (data in `src/core/dialect-system-tables.ts`, read through `DialectFact` by FROM only, DLCT-4): SQLite has `sqlite_master`, `sqlite_schema`, `sqlite_temp_master`, `sqlite_temp_schema` with the real columns `type`, `name`, `tbl_name` (TEXT), `rootpage` (INTEGER), `sql` (TEXT, nullable) ([SQLite schema table](https://www.sqlite.org/schematab.html)); PostgreSQL has `{}`. A user table of the same name wins; `main.` / `temp.` qualify; INSERT/UPDATE/DELETE do not look there, so writing stays the unknown-table error (the table is read-only).
- **Why not an `initialSchemas` table.** Every `.apply()` of a SQLite chain would carry it; #102 shows such additions cost instantiations per step. A lookup on a FROM miss costs nothing for chains that never name it.
- **SPEC-Q SQLT-Q-SYSTEM-TABLES.** The spec has no line on built-in catalog tables. Options: A) built-in read-only table with its real columns in every SQLite chain; B) leave to `queryUntyped`; took A.
- **Research.** Query builders do not type it: [rwsdk's Kysely-derived introspector](https://app.unpkg.com/rwsdk@1.5.7/files/dist/runtime/lib/db/DOSqliteIntrospector.js) hand-writes `sqlite_master` queries; Kysely has `db.introspection` instead of a typed table.
- **Not covered.** `pragma_table_info(...)` table-valued functions (remainder: needs argument parsing and per-pragma column rows).

## 2026-12-02 ALTER TABLE constraint actions (#245, track A)

- **What.** `RENAME CONSTRAINT old TO new` renames the constraint fact: its name (PGT-25, `ON CONFLICT ON CONSTRAINT`), the columns it involves, its FOREIGN KEY references and, for the PRIMARY KEY, the key's name (`JsqlDbRenameConstraintName`, src/core/jsql-constraints.ts). A name the table does not have changes nothing, like DROP CONSTRAINT (the state does not know every constraint name). `ALTER CONSTRAINT …` and `VALIDATE CONSTRAINT name` change no type and are skipped to `,` / `;`. `ADD … NOT VALID` then `VALIDATE CONSTRAINT` is the zero-downtime pattern ([PostgreSQL, ALTER TABLE](https://www.postgresql.org/docs/current/sql-altertable.html), "VALIDATE CONSTRAINT"); corpus-pg: lemmy 48 statements, supabase/auth 1.
- **SQLite.** None of the three exists there: the other-dialect error 1900 (data row `pg-constraint-action`, DSEL-5).
- **New codes.** 5409 "Expected constraint name … in RENAME CONSTRAINT", 5410 "Expected TO in RENAME CONSTRAINT" (the RENAME COLUMN codes 5400–5402 name the wrong statement).

## 2026-12-02 INSERT … SELECT gaps (#244, track A)

- **What.** (1) `INSERT INTO t (cols) (SELECT …)` reads the parenthesized query with the one parser of #157/#247 (`ParseParenQuery`, which now also takes the CTE scope of `WITH … INSERT`). (2) A SELECT without FROM may be followed by `RETURNING` or `ON` (`ON CONFLICT`): the select list ends there and the INSERT reads the rest, as after VALUES (DML-21). A plain `SELECT 1 RETURNING …` stays an error (1105, the statement expects `;`). Corpus-pg: harbor, documenso (parenthesized), river (`insert … select unnest(@a::bigint[]) returning …`, a common bulk-insert idiom).
- **Not covered.** `INSERT INTO t (SELECT …)` without a column list: the `(` is read as the column list (done in #281).

## 2026-12-02 SQLite's own unquoted names (#253, track A; SPEC-Q STMT-3)

- **What.** STMT-3 names PostgreSQL's reserved words; a SQLite chain now follows SQLite. Two lexer facts per dialect row (DLCT-4): `nameKeywords`, the keywords that are also unquoted names there (SQLite's fallback keywords the lexer reads as keywords: `row`, `rows`, `column`, `window`, `over`, `offset`, `do`, `like`, `end`), and `reservedNames`, the words PostgreSQL leaves free but that dialect rejects (`index`, `transaction`, `nothing`, `collate`). Every word was checked in SQLite 3.54.1 (better-sqlite3) as a column in CREATE TABLE, a SELECT list and WHERE. `cast` is left out: SQLite takes it in CREATE TABLE only, so the column could not be read unquoted anyway.
- **How.** The lexer marks the token of such a word (`NameMark`, src/lexer/sql-lexer-words.ts: `nameMark`); `AsIdent`, the one reader of every name position, honours the mark. Grammar positions still see the keyword (`TokenKey<"like">` with the mark is still that key), and a bare select alias is never a keyword, so `limit 1 offset 2`, `case … end`, `rows between`, `window w as (…)` read as before. PostgreSQL rows have `never` for both facts: unchanged.
- **Cost.** The mark is part of the cached word token (`WordToken`, keyed by word and dialect) and the fast keyword path only adds the marked words to an existing test, so a token pays nothing new; `AsIdent` tests one property first. tsconfig.test.json without the new test: 21,565,818 → 21,640,388 instantiations (+0.35%; a per-token mark in the parser monad cost +1.5% and was dropped).
- **SPEC-Q STMT-3.** It says "a word PostgreSQL does not reserve" for every chain. Options: A) each chain follows its own engine's rule (SQLite: its fallback keywords are names, `index` & co. are not); B) PostgreSQL's list for both. Took A (the corpus hit: Actual Budget's CRDT tables `row` / `column`).

## 2026-12-02 Quoted mixed-case type names keep their case (#258, track A)

- **What.** A type name is the words the lexer gives (STMT-2: an unquoted word folded to lower case, a quoted one as written); the type parser (`parse-sql-type-words.ts`) and the cast name (`SqlCastTypeNorm`, `resolve-cast.ts`) no longer lower-case them again. Before, `CREATE TYPE "Role"` registered `Role` while a column `"role" "Role"` and a cast `::"Role"` looked up `role`, so every Prisma enum column failed with 3506. Now `"Role"` and `role` are two types, as in PostgreSQL, for columns, `"Role"[]`, `public."Role"`, casts, `ALTER TYPE "Role" ADD/RENAME VALUE`, `DROP TYPE` and domains (`"Email"`). An unquoted non-ASCII word also keeps its non-ASCII case now (the lexer folds ASCII only, like PostgreSQL). CREATE FUNCTION is skipped, so its signatures need nothing.
- **Cost.** tsconfig.test.json without the new test: 21,721,355 → 21,705,008 instantiations (−0.08%).
- **Type map too.** The driver's type map and the comparison classes are looked up by the name as is (`sql-to-ts-conversion.ts`, `comparison-classes.ts`), so a composite `"Date"` is not `date` and `"TEXT"` (no such type in PostgreSQL) is 3506, not `string` (found by the spec-compliance review).
- **Side effect.** A quoted built-in name in upper case (`"INT"`) is no longer `int` in PostgreSQL (it is not there either); `"int4"` still is.
- **Not covered.** `ALTER TYPE … RENAME TO` is not parsed (1814), quoted or not; a separate gap (parsed since #252). SQLite folds quoted names in the lexer (SQLT-27): unchanged.

## 2026-12-02 Common PostgreSQL built-ins in the function catalog (#249, track A; SPEC-Q FN-26)

- **What.** Rows in `postgres-functions.ts`: sequences (`nextval`, `currval`, `setval`, `lastval`), session (`version`, `current_schema`, `current_database`, `current_setting`, `set_config`), advisory locks (`pg_advisory_lock`, `pg_advisory_xact_lock` → `void`; `pg_advisory_unlock`, `pg_try_advisory_lock`, `pg_try_advisory_xact_lock` → `boolean`; arguments `bigint`, so `$1` is typed), JSON (`jsonb_path_exists/match/query/query_array/query_first`, `jsonb_array_elements[_text]`, `json_array_elements[_text]`, `jsonb_object_keys`, `json_object_keys`, `jsonb_pretty`, `jsonb_insert`, `row_to_json`) and a few cheap others (`exp`, `ln`, `log`, `ceiling`, `chr`, `ascii`, `translate`, `to_hex`, `quote_ident`, `quote_literal`, `to_number`, `to_date`). The corpus-sqlite report names no missing functions.
- **Set-returning functions.** `unnest` and `generate_series` are already typed in the select list as one value per row (PGT-32), so `jsonb_array_elements` and the other one-column SRFs follow the same row shape (`FROM` use is not extended; `jsonb_each` & co. have two columns and stay out).
- **`void`.** `void` joins `PostgresTypeMap` as `string`: the `postgres` client returns an empty string for it. Cited: PostgreSQL's `pg_advisory_xact_lock` returns void and typed-query tools trip over it (https://github.com/jirikuncar/sqlty/issues/250, https://github.com/rails/rails/issues/29837); Prisma users select it as a typed constant instead; dbtyper types it instead of rejecting it.
- **`current_schema()`** is non-null here although PostgreSQL gives NULL with an empty search_path (rare); `current_setting(name, true)` can be NULL, so it is nullable only by argument nullability (known gap).
- **SPEC-Q FN-26.** No FN- line names these functions (FN-1 only says unlisted ones give 3619). Options: A) PostgreSQL's documented signatures as catalog rows; B) wait for a spec list. Took A.
- **Cost.** tsconfig.test.json: 21,812,977 → 21,853,781 instantiations (+0.19%, incl. the new test).

## 2026-12-02 README comparison: TypeSQL facts (#266, track A)

- **What.** Corrected #238: the README presented "TypeSQL needs TS 7.1" as a difference. A local head-to-head found TypeSQL 9.2.1 type-checks the same benchmark with identical diagnostics on TS 5.9.3 and 7.0.2; the peer dependency is declared, not enforced. The comparison now says so, and leads with what dbtyper does better (5/5 mistakes caught with codes, against 3/5; migrations as the schema source), then lists where TypeSQL wins with numbers (coverage 30/30 against 28/30, exactness, check time 0.23 s against 0.34 s, hover 85 ms against 140 ms).
- **Why.** A comparison that overclaims costs trust; no "faster" or "more precise" claim for dbtyper is made, because the benchmark shows the opposite. Sources for the other tools' needs stay the ones of #238 ([TypeSQL docs](https://typesql.karsli.net/guide/introduction), [SafeQL](https://safeql.dev/guide/getting-started.html)).
- **Limits stated in the README.** One schema, PostgreSQL only, 43 queries, one machine, TypeSQL from npm and dbtyper from an unreleased branch, scripted hover client. The benchmark source is local, not published.
- **Not claimed.** Spec PR #16 (correlated subqueries, LATERAL) is not mentioned in the README until it lands.

## 2026-12-02 `AT TIME ZONE` / `AT LOCAL` (#250, track A; SPEC-Q PGT-AT-TIME-ZONE)

- **What.** `x AT TIME ZONE z` and `x AT LOCAL` are parsed after an operand like COLLATE (they bind as tightly: tighter than `*` and `+`, per [PostgreSQL's operator precedence](https://www.postgresql.org/docs/current/sql-syntax-lexical.html#SQL-PRECEDENCE)) and become the call `timezone(z, x)`, which is what PostgreSQL runs ([Date/Time functions, AT TIME ZONE](https://www.postgresql.org/docs/current/functions-datetime.html#FUNCTIONS-DATETIME-ZONECONVERT)). One catalog row `timezone` with the result code `at-time-zone` types both forms: timestamptz → timestamp, timestamp → timestamptz, time/timetz → timetz, an untyped operand (string, parameter, NULL) → timestamp (PostgreSQL reads it as timestamptz, the preferred datetime type). `$1` as the zone is `text`. The lexer reads `at time zone` and `at local` (any case, spaces, comments between) as one key token each (`ReadAtWord`, src/lexer/sql-lexer-read.ts): the parser monad allows no two-token lookahead (check-monad: a consumed stream cannot be read again). `at` before anything else stays a word, so `select id at from t` is still an alias and a column named `at` still a column.
- **SQLite.** No such operator: 1900 (data row `pg-at-time-zone`, DSEL-5), checked by the expression parser (the phrase table splits phrases into single-word tokens).
- **Not covered.** A non-datetime operand (`5 at time zone 'utc'`) is typed timestamp instead of an error. A column named `at` with the bare alias `local` (`select at local from e`) now reads as `AT LOCAL` in PostgreSQL (in SQLite fixed by #281).
- **Cost.** tsconfig.test.json without the new test: 21,854,517 → 21,886,822 instantiations (+0.15%; every non-keyword word tests for `at` in the lexer).
- **SPEC-Q PGT-AT-TIME-ZONE.** No spec line. Options: A) PostgreSQL's documented behaviour; B) keep rejecting with a clear error. Took A.
- **Research.** Tools that ask the database get this for free; the pains users report are about which of timestamp / timestamptz they get back and how the driver maps it ([sqlc#3837](https://github.com/sqlc-dev/sqlc/issues/3837), [kysely-codegen#243](https://github.com/RobinBlomberg/kysely-codegen/issues/243), [drizzle-orm#1587](https://github.com/drizzle-team/drizzle-orm/issues/1587)), which is why the result type follows PostgreSQL exactly; [EDB, AT TIME ZONE explained](https://www.enterprisedb.com/index.php/postgres-tutorials/postgres-time-zone-explained).

## 2026-12-02 Named arguments of built-ins (#251, track A; SPEC-Q FN-NAMED-ARGS)

- **What.** `f(name => value)` and the older `f(name := value)` ([PostgreSQL, named notation](https://www.postgresql.org/docs/current/sql-syntax-calling-funcs.html#SQL-SYNTAX-CALLING-FUNCS-NAMED)) for the built-ins listed in `PostgresNamedParams` (src/parser/postgres-functions.ts, the dialect's `functionCatalog.namedParams` fact, DLCT-4): `make_interval`, `make_date`, `make_time`, `make_timestamp`, `make_timestamptz`, with the names of `pg_proc.proargnames` (`make_interval` takes plural names, `days`, `secs`; the PostgreSQL 13 manual once listed them singular: [pgsql-docs thread](https://postgrespro.com/list/thread-id/2511576)). These are the functions whose result does not depend on which argument is where, so the values are typed in the order written. Any other name or function is the new error 3640 (pass the argument by position); SQLite has no named notation: 1900 (data row `pg-named-arg`). User functions with named parameters belong to #224.
- **How.** The argument is parsed as usual; a plain name followed by `=>` (or `:` `=`) is then the name, and the value after it the argument (`ParseNamedArgValue`, src/parser/parse-function-call.ts). `=>` was a custom operator to the expression parser, so `secs => 5` was read as the column `secs` (2300); it is no operator now (it is none in PostgreSQL since hstore's was removed in 9.0), so the expression stops before it. A first try made `word =>` one lexer token: +0.7% instantiations on tsconfig.test.json (a template test of the rest of the text after every word); dropped.
- **Not covered.** A bare parameter as a named value (`secs => $1`) is not typed by name (2405; cast it). Mixing (a positional argument after a named one, which PostgreSQL rejects) is not checked.
- **SPEC-Q FN-NAMED-ARGS.** No spec line. Options: A) PostgreSQL's documented names for the built-ins above, 3640 otherwise; B) reject all named notation with a clear error. Took A.
- **Research.** No sqlc/pgtyped/kysely issue found on named notation; the known trap is the `make_interval` names ([database.guide on make_interval](https://database.guide/how-make_interval-works-in-postgresql/): one positional argument is years, so dropping a name silently changes the value), which is why an unknown name is an error rather than a positional fallback.
- **Codes.** 3640 (3621…3629 are used on the user-functions branch, #224).
- **Cost.** tsconfig.test.json without the new test: 21,959,141 → 21,966,768 instantiations (+0.03%).

## 2026-12-02 `ALTER TYPE … RENAME TO` and row-value comparison (#252, track A; SPEC-Q TYPE-RENAME-TO, EXPR-ROW-COMPARE)

- **RENAME TO.** `ALTER TYPE [IF EXISTS] [schema.]enum RENAME TO new` moves the enum to `new` in its schema, and its users follow, as in PostgreSQL, where a column refers to the type by OID ([ALTER TYPE](https://www.postgresql.org/docs/current/sql-altertype.html)): enum column shapes (`arg: [name, schema]`), arrays of them, domains over it, and the `schema.name` marks of `user_types` (views). One walk over the schemas (`JsqlDbRenameEnum`, src/core/jsql-rename-type.ts), rebuilding objects from their pairs and tuples element by element (#192); a rename is rare, so the walk's cost is paid only there. The old name is free afterwards (`CREATE TYPE mood` again works; lemmy renames an enum, creates a new one with the old name, migrates and drops the renamed one). A name the schema already has for a type: 3215. `RENAME` followed by neither `VALUE` nor `TO`: 1818 (it was 1814 "Expected `value` after `ADD`", the wrong statement). The new name keeps the case it is written in (STMT-2, #258). Composite types and domains have their own ALTER statements: not covered.
- **Row comparison.** `(a, b, …) op (c, d, …)` for `=`, `<>`/`!=`, `<`, `<=`, `>`, `>=` ([row-wise comparison](https://www.postgresql.org/docs/current/functions-comparisons.html#ROW-WISE-COMPARISON)). The parser reads a parenthesized list as a `row` node (src/parser/parse-expression-row.ts); the comparison of two rows is written at parse time with the nodes that exist (`=`: every pair equal, AND; `<>`: some pair different, OR; ordering: `a < c OR (a = c AND (b < d))`, the last element with the operator as written), so typing, nullability, parameter types and NOT NULL narrowing need nothing new. Rows of different lengths: 2608; a row anywhere else (select list, `IN`, against a subquery, arithmetic): 2607.
- **Research.** Row comparison is the idiom of keyset pagination (`where (created_at, id) < ($1, $2)`), which is where users meet it ([lemmy#4287](https://github.com/LemmyNet/lemmy/pull/4287), [Cybertec on keyset pagination](https://www.cybertec-postgresql.com/en/keyset-pagination-with-descending-order/), [a Drizzle cursor bug report](https://dev.to/kingsleyonoh/the-cursor-pagination-that-worked-until-five-rows-shared-a-timestamp-47p3)); a hand-expanded OR chain is the usual workaround in tools that lack it ([mammoth#215](https://github.com/ff00ff/mammoth/issues/215)). The rewrite is only for typing: the SQL is sent as written (UX-9), so PostgreSQL still uses the multicolumn index.
- **Not covered.** `(a, b) IN ((1, 2), …)`, `(a, b) = (SELECT x, y …)`, `ROW(a, b)`, `IS [NOT] DISTINCT FROM` of rows (2607).
- **SPEC-Qs.** TYPE-RENAME-TO: TYPE lists RENAME TO under "Not yet". EXPR-ROW-COMPARE: no line. Options for both: A) PostgreSQL's documented behaviour; B) keep rejecting with an error naming the construct. Took A.
- **Codes.** 1818, 2607, 2608, 3215.
- **Cost.** tsconfig.test.json without the new test: 22,048,538 → 22,069,528 instantiations (+0.10%).

## 2026-12-02 EXPR-33 row comparisons on SQLite (#268, track A)

No source change was needed: the PostgreSQL row-comparison code (#252) already types `(a, b) op (c, d)` on SQLite (comparison is `number` there, nullable if an element is; 2607/2608 as in the spec). Added `test/sqlite/expr-33-row-comparison.test-d.ts` and a real-SQLite check on both drivers (`test/runtime/expr-33-row-comparison-sqlite.test.ts`: results 0/1/null; SQLite itself rejects mismatched lengths and a bare row, matching 2608/2607). No spec difference except that SQLite's boolean is 0/1.

## 2026-12-02 `ALTER TYPE … RENAME TO` on a wide table: raw TS2589 (#271, track A; bug)

- **Found.** The PostgreSQL corpus run (#259) of lemmy's chain reported one TS2589 with no source position. Bisected with the corpus harness (global diagnostics polled after each statement): statement 2058, `ALTER TYPE community_visibility RENAME TO community_visibility__;` (migration 2025-08-01-000042). It is on sqlite-pg/main-track too (22d49d2), not only on feat/corpus-gaps; the chain's length (LIM-3) and the DO unwrap / comma FROM are not involved.
- **Cause.** The rename walk (`JsqlDbRenameEnum`, #252) rebuilt every tuple of the schema, the column `order` among them, by head/tail recursion: one instantiation level per element, on top of the parser's own stack. A table of ~35 columns or more ended past TypeScript's depth limit of 100 (probe: 3 tables of 32 columns pass, of 42 fail); lemmy's `community` has more. Alone, outside the parser, the same walk passes, which is why it shows only in a chain. The harness reads types through `getTypeAtLocation`, so the error had no node to attach to.
- **Fix.** Tuples are mapped with a homomorphic mapped type (`{ [K in keyof T]: RenameIn<T[K], …> }`), which TypeScript resolves to a fresh tuple in one level ([mapped types on tuples, TS 3.1](https://www.typescriptlang.org/docs/handbook/release-notes/typescript-3-1.html#mapped-types-on-tuples-and-arrays)); the elements are resolved, so the new state keeps no reference to the old one (#192; `alterTypeRenameTo` added to `chain-repeated-ddl-postgres`, 40 renames in a chain). `test/stress/rename-enum-wide-table-271` renames an enum used by two 120-column tables (300 columns pass in the probe). The same family of failure is documented for other type-level tools ([Kysely, excessively deep types](https://kysely.dev/docs/recipes/excessively-deep-types)).
- **Cost.** `typecheck:test` 22,177,001 -> 22,176,273 (-728); the 3-table probe: 32 columns 384,523 -> 383,452. lemmy's chain: no TS2589, the rename statement 98 ms, results unchanged (412 failures on main-track before and after).

## 2026-12-02 Parenthesized joined table in FROM (#283, track A; bug)

- **What.** `FROM (a JOIN b ON …)` is read like the join without parentheses, nested groups too (`((a JOIN b …) LEFT JOIN c …)`, the form `pg_dump` writes for every view with a join). PostgreSQL's grammar: `table_ref: '(' joined_table ')'` ([SELECT, FROM clause](https://www.postgresql.org/docs/current/sql-select.html#SQL-FROM)); SQLite's: `table-or-subquery: ( join-clause )` ([SELECT](https://www.sqlite.org/lang_select.html)). Same meaning in both dialects, so no dialect row.
- **How.** After `(` in FROM, a name (not a word that starts a query: `select`, `with`, `values`, `delete`, …) or another `(` starts a group (`ParseParenFromItem`, src/parser/parse-select-from.ts); anything else stays a derived table (1102 as before). The group is parsed with only the CTEs in scope, so a RIGHT/FULL join inside it makes only its own left side nullable, then its items join the outer scope like one item (an outer join around the group makes all of them nullable).
- **Not covered.** An alias on the group (`(a JOIN b ON …) AS j`, which hides the inner names) is not parsed (1105); `(t)` without a join is accepted although PostgreSQL rejects it.
- **Cost.** tsconfig.test.json without the new test: 22,491,853 → 22,493,526 instantiations (+0.01%).

## 2026-12-02 `ARRAY(subquery)` and data-modifying CTEs without RETURNING (#284, track A; SPEC-Q PGT-ARRAY-SUBQUERY)

- **Found.** The corpus-queries run: both shapes were accepted and typed `unknown` (the parser gave `never`, which the statement loop read as a skipped statement).
- **`ARRAY(subquery)`.** A new AST node `array_subquery` (src/parser/parse-expression-primary.ts): the subquery is parsed like a scalar subquery (one column, 3100 otherwise) and typed as a non-null array of that column's type, as PostgreSQL does ([array constructors](https://www.postgresql.org/docs/current/sql-expressions.html#SQL-SYNTAX-ARRAY-CONSTRUCTORS): no rows give an empty array, not NULL). `ARRAY(` without SELECT/WITH is 1101.
- **CTE without RETURNING.** `WITH x AS (UPDATE … ) …` failed on the `)` after the SET list (now an end of the SET list; elsewhere the statement end reports it, 1105), and an UPDATE or DELETE without RETURNING had no `returning` for the CTE: the CTE now has no columns then (PGT-26).
- **SPEC-Q PGT-ARRAY-SUBQUERY.** No spec line for `ARRAY(subquery)`. Options: A) PostgreSQL's behaviour (non-null array of the column type); B) an error naming the unsupported construct. Took A.
- **Cost.** tsconfig.test.json without the new test: 22,492,859 → 22,491,305 instantiations (−0.01%).

## 2026-12-02 STMT-3 leftovers: `ON CONFLICT (key)`, a CTE named `view`, `AS rows` (#288, track A; bug)

- **What.** Three places still read only plain identifiers where STMT-3 wants every word PostgreSQL does not reserve: the `ON CONFLICT (…)` column list (1206) and the CTE name of `WITH` (1111) now read the name through `AsIdent`, like the FROM item and the CTE column list already did; `rows` (unreserved in PostgreSQL, [Appendix C, SQL key words](https://www.postgresql.org/docs/current/sql-keywords-appendix.html)) joins `NonReservedWords` and leaves SQLite's `nameKeywords` row, which only lists words beyond those. The window frame and `FETCH … ROWS` read the raw token, so they are unchanged.
- **Not covered.** Other lexer words PostgreSQL does not reserve (`add`, `by`, `drop`, `if`, `over`, `return`, `returns`, `set`) and the column-name-only ones (`between`, `exists`, `row`, `values`) stay keywords in PostgreSQL: several of them end a FROM item or start a clause, so each needs its own check of where a bare alias would swallow it.
- **Cost.** tsconfig.test.json without the new test: 22,599,924 → 22,600,387 instantiations (+0.002%).

## 2026-12-02 Short type names in casts (#282, track A; bug, TYPE-3)

- **Cause.** A cast to a name with no cast row (`timestamptz`, `timetz`) kept the name as written, so the driver's type map (keyed by the canonical name) had no entry: 3506. Column declarations were normalized already. `DialectCastRow` (src/core/dialect-types.ts) now gives the canonical name, so `x::timestamptz`, `CAST(x AS timestamptz)` and `:p::timestamptz[]` are `Date`, and the arithmetic and `unnest` errors that followed from it are gone.
- **Cost.** tsconfig.test.json without the new test: 22,702,876 → 22,702,197 instantiations (−0.003%).

## 2026-12-02 `EXISTS (…)` is an operand: `SELECT EXISTS (…)::boolean` (#287, track A; bug)

- **What.** `EXISTS (SELECT …)` was parsed only at the start of a NOT/AND/OR operand and returned as a whole, so nothing could follow it but `AND`/`OR`: `exists (…)::boolean` (a common sqlc idiom for a non-null bool), `exists (…) = false` gave 1106/1105. It is now an operand next to `CAST` and `CASE` (`ParseExistsOperand`, src/parser/parse-expression-relational.ts, called from `TryOperandScalarUntyped`), as in PostgreSQL's grammar, where `EXISTS select_with_parens` is a `c_expr` ([gram.y](https://github.com/postgres/postgres/blob/master/src/backend/parser/gram.y)); SQLite's `[NOT] EXISTS (select)` is an `expr` too ([SQLite expressions](https://www.sqlite.org/lang_expr.html)). `NOT EXISTS` is `NOT` over that operand. Casts, comparisons, operators and postfixes after it come from the operand path; the AST and its typing (EXPR-16, CORE-4) are unchanged.
- **Not covered.** `exists (…)::int` gives 4503 (boolean → integer), although PostgreSQL allows that cast: a cast-table question, not this parse.
- **Cost.** tsconfig.test.json without the new test: 22,745,922 → 22,762,708 instantiations (+0.07%; every operand tests one more keyword).

## 2026-12-02 `NULL::T` is a NULL of type T (#290, track A; bug)

- **Cause.** The cast resolver (src/parser/resolve-cast.ts) gave the `null` type back for a NULL operand, so `NULL::bigint AS hits` view columns were `null` and `hits + 1` was 2701. PostgreSQL types the constant by the cast ([type conversion, value storage](https://www.postgresql.org/docs/current/typeconv-query.html)); it is now nullable T: built-ins, enums and domains, and `NULL::T[]` is a nullable array (not an array of NULLs). A bare `NULL` stays `null`.
- **Cost.** tsconfig.test.json without the new test: 22,747,771 → 22,747,888 instantiations (+0.0005%).

## 2026-12-02 `timestamptz - timestamp` (#291, track A; bug, PGT-30)

- **Cause.** Subtraction of two datetimes was an interval only for the same type name. PostgreSQL casts `timestamp` to `timestamptz` and `date` to `timestamp` implicitly ([datetime operators](https://www.postgresql.org/docs/current/functions-datetime.html#OPERATORS-DATETIME-TABLE)), so `timestamptz - timestamp`, `timestamp - date` and `date - timestamp` are intervals too (src/parser/resolve-operators.ts). Prisma maps DateTime to `timestamp(3)`, which is where `now() - col` met it.
- **Cost.** tsconfig.test.json without the new test: 22,850,607 → 22,850,421 instantiations (−0.001%).

## 2026-12-02 A parameter in a grouped SELECT (#285, track A; bug, SEL-27)

- **Cause.** The GROUP BY check (src/parser/parse-select-grouped-valid.ts) took a parameter as an ungrouped column, so `count(*) < :n::int` was 3403. A parameter is one value for the whole query, like a literal (PostgreSQL accepts it outside an aggregate); `:name`, `$n` and `?` now pass like literals.
- **Cost.** tsconfig.test.json without the new test: 22,894,397 → 22,895,475 instantiations (+0.005%).

## 2026-12-02 JSON set-returning functions in FROM (#286, track A; PGT-45; SPEC-Q SEL-COMMA-SRF)

- **What.** `jsonb_array_elements[_text]`, `json_array_elements[_text]`, `jsonb_object_keys`, `json_object_keys` and `jsonb_path_query` are FROM items like `unnest`/`generate_series` (PGT-32), as PGT-45 says. The list is data: the new catalog fact `fromFunctions` (`PostgresFromFunctions`, src/parser/postgres-functions.ts; SQLite `{}`, where `FROM unnest(…)` is now 2200 instead of a function error), with the name PostgreSQL gives the column: the four `*_array_elements*` functions are declared with `OUT value` ([JSON functions](https://www.postgresql.org/docs/current/functions-json.html)), so their column is `value`; the others are named after the alias, else the function. The FROM-function code moved to src/parser/parse-select-from-function.ts (file size).
- **Alias.** `FROM jsonb_array_elements(x) AS e`: `e` reads the element (PostgreSQL's whole-row reference of a one-column function, the common `e ->> 'k'` idiom) and `e.value` too; `value` is a hidden column (CORE-9's mechanism), so unqualified `value` and `*` do not see it. `*` gives `e` where PostgreSQL gives `value` (known difference). `AS e(v)` names the column `v`.
- **Nullability.** Non-null elements as for `unnest`, except the `*_text` variants, whose catalog row is nullable (a JSON `null` element is SQL NULL, PGT-45).
- **Comma.** `FROM t, jsonb_array_elements(t.doc) e` (and `unnest`, `generate_series` after a comma) is accepted like SQLite's table-valued functions after a comma (SQLT-72): PostgreSQL treats a function in FROM as LATERAL, and this is how most real queries call these functions. SPEC-Q SEL-COMMA-SRF: SEL lists comma lists as "Not yet" except SQLite's table functions. Options: A) PostgreSQL's behaviour, a set-returning function may follow a comma; B) keep 1115. Took A.
- **Research.** Tools that parse SQL themselves trip over the same thing ([sqlc#1979](https://github.com/sqlc-dev/sqlc/issues/1979): "column does not exist" with `jsonb_each` in FROM, with and without an alias); the PostgreSQL list advises set-returning functions in FROM rather than the select list ([pgsql-general](https://www.postgresql.org/message-id/b474e5dd-3506-f5d9-e982-33ae9b759e17%40gmx.net)).
- **Not covered.** `jsonb_each`/`json_each` (two columns), `WITH ORDINALITY`, `ROWS FROM`, `LATERAL`.
- **Cost.** tsconfig.test.json without the new test: 22,825,757 → 22,830,492 instantiations (+0.02%).

## 2026-12-02 `:p = ANY(array_column)` (#292, track A; bug, CORE-6)

- **Cause.** `ANY` / `ALL` / `SOME` over an array typed the result but not a parameter on the left, so `:r = any(roles)` was 2405. The parameter now takes the array's element type, non-null (src/parser/resolve-expression-collections.ts), the mirror of `id = ANY(:ids)` (FN-22).
- **Cost.** tsconfig.test.json without the new test: 22,982,607 → 22,983,887 instantiations (+0.006%).

## 2026-12-02 CASE with string literals and an enum (#289, track A; bug, PGT-14)

- **Cause.** The CASE result took the first branch's type, so `CASE … THEN 'draft' ELSE status END` was text and the assignment to the enum column 2507. PostgreSQL resolves untyped literals to the type of the other branches ([UNION, CASE and related constructs](https://www.postgresql.org/docs/current/typeconv-union-case.html)): the CASE is now the enum when a branch is an enum and the others are string literals (src/parser/resolve-expression-case.ts), and every such literal is checked against the labels (2511; the literals seen so far are kept as a union of their ASTs). Literals alone stay text; a text column next to an enum stays 2502.
- **Cost.** tsconfig.test.json without the new test: 23,080,494 → 23,082,061 instantiations (+0.007%).

## 2026-12-02 INSERT … SELECT with repeated output names (#294, track A; bug, DML-7)

- **Found.** The bulk-insert idiom `INSERT INTO t (a, b, c) SELECT 1, unnest(:s::text[]), unnest(:m::int[])` gave 2508 for `b`: the SELECT result is a record keyed by output name, and both unaliased `unnest` items are named `unnest`, so the second one's type overwrote the first before the position match (DML-7) read them. Two columns of the same name (`a.name, b.name`) had the same problem; a later set-operation arm too (3409).
- **Fix.** In a positional SELECT (INSERT … SELECT, a later set-operation arm), an output name an earlier item already has becomes the item's positional name `__colN` (`UniqueOutName`, src/parser/parse-select-names.ts), in both the name list and the result record, so each position keeps its own type. A non-positional SELECT is unchanged (PostgreSQL allows repeated names there; the result record keeps CORE-11's duplicate check). The branch is taken outside the accumulator, so a plain SELECT pays one test per item: a first version inside the accumulator cost +19% instantiations.
- **Research.** The `unnest` bulk insert is how sqlc users insert many rows with one statement ([sqlc#218](https://github.com/sqlc-dev/sqlc/issues/218): arrays as parameters expanded by `unnest`; [pgvector-go#20](https://github.com/pgvector/pgvector-go/issues/20): one `unnest` per column in a SELECT; [an unnest cheat sheet](https://dev.to/forbeslindesay/postgres-unnest-cheat-sheet-for-bulk-operations-1obg)), so it must type.
- **Cost.** tsconfig.test.json without the new test: 23,040,674 → 23,079,304 instantiations (+0.17%).

## 2026-12-02 Output names as PostgreSQL's FigureColname (#293, track A; SEL-7 @ spec 370157e)

- **What.** An unaliased item is named as PostgreSQL names it ([parse_target.c, FigureColnameInternal](https://github.com/postgres/postgres/blob/master/src/backend/parser/parse_target.c)): `EXISTS` → `exists`, `ARRAY[…]` / `ARRAY(…)` → `array`, `ROW` → `row`, a scalar subquery → its column's name, `CASE` → its ELSE result's name when that has one, else `case`; columns, calls and casts as before (`FigureColname`, src/parser/parse-select-resolve.ts). Only an item that gets `?column?` needs an alias in a list of several items (3402). The old rule gave `?column?`, a key the driver never returns while the real one was missing from the row type.
- **SEL-Q11 A.** A cast of an unnamed operand (`1::int`) stays `?column?`; PostgreSQL names it after the type (`int4`).
- **SQLite** keys by the expression text (SQLT-28): unchanged.
- **Cost.** tsconfig.test.json without the new test: 23,138,450 → 23,159,354 instantiations (+0.09%; every unaliased item goes through the longer naming chain).

## 2026-12-02 A derived table sees the CTEs of its statement (#304, track A; bug, SEL-19, SEL-20)

- **Finding.** The issue's query (`with c as (select 1 as x) select id from t where exists (select 1 from c)`) was already typed on 718de6f in both dialects (#211); probing nearby shapes found the real gap: a derived table `(select … from c) s` was parsed with no CTEs in scope (`ParseParenDerivedSelect` passed `{}`), so it was 2200 at the top level, in a JOIN, in `UPDATE … FROM` and inside an EXISTS subquery. Both engines make a WITH query visible in every sub-SELECT of its statement ([PostgreSQL WITH queries](https://www.postgresql.org/docs/current/queries-with.html), [SQLite WITH clause](https://www.sqlite.org/lang_with.html)).
- **Fix.** `ParseParenDerivedSelect` (src/parser/parse-select-subquery.ts) passes `CteDefsOnly<OuterScope>` as the inner SELECT's CTE base: the CTE definitions only, never the outer FROM items (SEL-19: no LATERAL; a derived table's entries are `__subquery__`, so an earlier derived table is not visible by name either). Tests: test/full/cte-visible-in-exists-304.test-d.ts.
- **Not changed.** A comma-separated FROM list (`from c, u`) is 1115 with or without CTEs; `DELETE … USING (select …) s` is 1120.
- **Cost.** tsconfig.test.json without the new test: 23,415,102 → 23,416,088 (+0.004%).

## 2026-12-02 SQLite json_array / json_object never null (#305, track A; bug, SQLT-49)

- **Fix.** The rows `json_array` and `json_object` of src/parser/sqlite-functions.ts are `non-null` (were `args`, nullable when an argument is): SQLite gives `[null]`, `{"a":null}`, `[]`, `{}` for `json_array(null)`, `json_object('a', null)` and the empty calls (checked on node:sqlite), as the SQLT-49 Check types them. The other json rows keep `args`. The held #42 branch (SQLT-82) already makes the `jsonb_` twins non-null; its SPEC-Q SQLT-82 option A for the json rows is now built.
- **Not changed.** `json_quote(null)` gives the text `null` in SQLite but stays `args` (no spec line or issue says otherwise).
- **Cost.** tsconfig.test.json without the new test: 23,611,758 → 23,611,500.

## 2026-12-02 SQLite json_quote never null (#306, track A; SQLT-49)

- **Fix.** The row `json_quote` of src/parser/sqlite-functions.ts is `non-null` (was `args`), as for `json_array` / `json_object` (#305): `json_quote(null)` is the text `null` in SQLite, as the SQLT-49 Check types it (`select json_quote(nick) as q from t` → `{ q: string }`). One catalog row; test: test/sqlite/sqlt-49-json-array-object-non-null-305.test-d.ts.

## 2026-12-02 Done-Checker start script (#307, track A; tooling)

- **What.** `scripts/done-check-start.sh` (spec-driven §6.7): `npm run build`; a scratch consumer in `<run>/done-check/scratch` (or `.done-check/scratch`, gitignored) with a strict tsconfig, `node_modules/dbtyper` linked to the checkout (so imports go through the exports map and `dist/`, like a user's), starter files `src/sqlite.ts` and `src/postgres.ts` (a two-migration chain plus a query each), a real `app.db` made with `sqlite3`; a postgres:16-alpine container on a free port when `docker info` works (URL in `scratch/pg-url`); a ready file (scratch path, commands, PG URL) written last. The script then sleeps; the harness's SIGTERM runs a trap that removes the container (`--stop` does the same by hand, `--no-wait` skips the sleep).
- **Why under `{run}/done-check/`.** The checker may write only `./done-check/**` of its run directory, so the files it edits must live there, not in `code/` (read-only checkout). Because the run directory has no `node_modules`, the scratch has its own with symlinks (`dbtyper`, `postgres`, `@types/node`).
- **Why `code/node_modules/.bin/tsc`, not `npx tsc`.** The checker's cwd is the run directory; `npx` there would download a TypeScript. The linked checkout's tsc is used by path.
- **Not researched.** No design choice here beyond plumbing; the compose file of examples/typed-postgres uses the same image family.
- **Flags.** `done-check run --spec <spec dir with product/ and verification/> --ids <IDS> --code <repo> --rev <sha containing the script> --link node_modules=<repo>/node_modules --start "scripts/done-check-start.sh --run {run}" --ready "{run}/ready" --ready-timeout 300 --allow "code/node_modules/.bin/tsc --noEmit -p done-check/scratch" --allow "node done-check/scratch/" --allow sqlite3 --allow psql`

## 2026-12-02 README facts from xata's fact-check (#266 follow-up, track A; docs only)

- **What.** (1) The README example now shows `name: string | null` (tsc prints `{ email: string; id: string; name: string | null; }[]` for `display_name as name` from `auth.users`, checked with examples/typed-postgres). (2) TypeSQL check time re-measured on `dc27482c` with xata's sql-bench (copy, `node_modules/dbtyper` linked to the worktree), TypeScript 7.1.0-beta, alternating tools, 5 runs each: dbtyper median 0.304 s (0.299-0.320), 895,860 instantiations; TypeSQL 9.2.1 median 0.213 s (0.196-0.219), 638,730; the README states the numbers with the run count and the ±20-30% session noise (xata saw 0.33 vs 0.23 s on `8c2c442`). The hover figures were not re-run and say so. (3) docs/SUPPORTED-SQL.md says precisely that triggers are skipped (PGT-21, SQLT-23); no text claimed they were unsupported.
- **Not researched.** Docs only, no design choice.

## 2026-12-03 Exported db with `declaration: true` (#312, track A; bug)

- **Cause.** With `declaration: true`, `export const db = sqlMigrations(…).database()` (or a helper returning a query) emits a .d.ts that prints the schema state. The state keeps the names of the type aliases the chain built it with (`NotNullType`, `NonNull`, `SqlTypeOf`, `FromEntries`, `MergeRecords`, `JsqlConstraints`, `JsqlDomainType`, `JsqlColumnFactsOf`, the `SqlMigrations` interface of an exported chain). None was exported by the package, so an installed dbtyper gave TS2883 ("cannot be named without a reference to 'NotNullType'").
- **Options.** A) export every type an inferred public type can reach from the package entry (type-only); B) rewrite the chain so no alias name survives (inline object types). Took A: B is fragile (any new alias in the state breaks it again, and an interface such as `SqlMigrations` must be exported anyway), and A is what TypeScript recommends for TS2742/TS2883 ([microsoft/TypeScript#47663](https://github.com/microsoft/TypeScript/issues/47663), [microsoft/TypeScript#5711](https://github.com/microsoft/TypeScript/issues/5711)): re-export the type from the entry so the declaration emitter can name it. The exports are reachability only, not a stable API (comment in src/index.ts).
- **Test.** examples/typed-sqlite-node: `tsconfig.declaration.json` emits the declarations of `src/` and `declaration/` (a PostgreSQL and a SQLite schema with schemas, enums, domains, identity, generated, arrays, ALTER TABLE, views, CTAS, and exported query helpers) with `preserveSymlinks`, so "dbtyper" is seen at `node_modules/dbtyper` as an installed package is (the workspace link resolves to the repo otherwise and TS prints a relative path instead of failing); `tsconfig.declaration-use.json` type-checks a consumer of the emitted .d.ts. Both run in the example's `typecheck`, so in `test:ci`. Before the fix: TS2883 on `NotNullType`.

## 2026-12-03 PostgreSQL array_length and the array bounds are nullable (#308, track A; bug, FN-19, FN-Q2, PGT-32)

- **Fix.** The `array_length` row of src/parser/postgres-functions.ts is `null` (was `args`): PostgreSQL gives NULL for an empty array and for a dimension the array lacks (`array_length('{}'::int[], 1)`, found by xata's rc-a review on PG 17), whatever the argument's nullability. FN-Q2 keeps this for now A (nullable, the engine's behaviour); the FN-19 Check line still says `n: number` (SPEC-Q to the spec session).
- **Same check.** `cardinality` stays `args` (it is 0 for an empty array, NULL only for a NULL array). New rows `array_upper`, `array_lower`, `array_ndims` (integer) and `array_dims` (text), all `null`: they were unknown functions (3619) and are NULL for an empty array ([PostgreSQL docs, array functions](https://www.postgresql.org/docs/current/functions-array.html)). No arity rule (no new error code); a wrong count is PostgreSQL's run-time error.
- **Not researched further.** A catalog row fixed to the engine's documented behaviour; no design choice.

## 2026-12-03 Upsert: an unqualified column in DO UPDATE is the target row in SQLite (#309, track A; bug, SQLT-40, PGT-24)

- **Finding.** `insert into kv (key, value) values (?, 1) on conflict (key) do update set value = value + 1` gave 3404 in both dialects. SQLite runs it and reads the existing row (`value` 5 → 6 → 7, test/runtime/sqlt-40-upsert-unqualified-target-309.test.ts on better-sqlite3 and node:sqlite; [SQLite UPSERT](https://www.sqlite.org/lang_upsert.html): column names in a DO UPDATE refer to the original row, `excluded.` to the proposed one). PostgreSQL rejects it (`column reference "value" is ambiguous`, xata's rc-a review on PG 17), so 3404 stays there.
- **Options.** A) a dialect fact, the engine's behaviour per dialect; B) the issue's guess that PostgreSQL reads the target too. Took A (B is not what PostgreSQL does).
- **Fix.** Dialect fact `excludedUnqualified` (src/core/dialect.ts): `"ambiguous"` (PostgreSQL) or `"target"` (SQLite). `InsertExcludedScope` (moved to src/parser/parse-insert-on-conflict.ts, its only user) marks every `excluded` column `hidden` (the CORE-9 mechanism of `JOIN … USING`) where the fact is `"target"`, so the unqualified lookup sees the target only and `excluded.x` still resolves. `SqliteNameKeywords` moved to dialect-types.ts to keep dialect.ts under 400 lines.
- **Not researched further.** Engine behaviour, checked in both engines' docs and SQLite itself; no design choice.

## 2026-12-03 Aggregate in WHERE; substr arity (#310, track A; bug, PGT-28, SQLT-44, product/functions.md "aggregates are not used in WHERE")

- **Finding.** `select id from t where count(*) > 1` and `select substr() from t` were accepted. Both engines reject them: SQLite (node:sqlite) `misuse of aggregate function count()` (also in JOIN ON and UPDATE/DELETE WHERE), `wrong number of arguments to function substr()` for 0, 1 and 4 arguments; PostgreSQL `aggregate functions are not allowed in WHERE` / `in JOIN conditions`, and no `substr` of 0, 1 or 4 arguments.
- **Fix.** `ParseWhereExpression` (src/parser/parse-where-expression.ts), the one condition parser of WHERE, JOIN ON, HAVING and the ON CONFLICT WHEREs, gives 3420 `Aggregate functions are not allowed in <clause>` when the condition calls an aggregate and the clause is not HAVING. It reuses `AstContainsAggregateCall` (parse-select-grouped-aggregate.ts, now exported), so the aggregate test is the catalog's (`max(n, 1)` is SQLite's scalar max and stays valid) and a subquery is not searched. The arity rule `twoOrThree` (3647 `<name> takes 2 or 3 arguments`) is on `substr` and `substring` in both catalogs; `substring(s from 1 for 2)` counts 3.
- **Not caught yet.** An aggregate inside the arguments of a non-aggregate call (`where coalesce(sum(n), 0) > 1`): `AstContainsAggregateCall` does not search call arguments, and changing that would change the grouped-select rule too. A window function in WHERE.
- **Codes.** 3420, 3647 (3418/3419 and 3641…3646 are taken by held branches; reserved-codes.txt).
- **Cost.** tsconfig.test.json without the new test: 23,776,185 → 23,895,167 instantiations (+0.5%, the aggregate walk of every WHERE / ON condition); with it 23,978,882.

## 2026-12-03 Unknown table of a known schema (#311, track A; bug)

- **Finding.** `select … from shop.ordrs` with the schema `shop` gave 2207 `Unknown schema or table shop in FROM`: the message named the schema, which exists (xata's rc-a review). PostgreSQL says `relation "shop.ordrs" does not exist`, SQLite `no such table: main.ordrs`.
- **Fix.** `MissingQualifiedTableError` (new src/parser/name-suggest.ts) for FROM / JOIN (parse-select-from.ts), INSERT / UPDATE / DELETE targets (parse-table-ref.ts) and three-part column names (resolve-column-ref.ts): an unknown schema stays 2207; a known one gives 2200 `Unknown table shop.ordrs in FROM`, or the new 2222 `…; did you mean shop.orders?` when a table or view of that schema is one edit away (words of 4+ letters). The edit test is STMT-19's `IsOneEdit`, moved from statement-keywords.ts to name-suggest.ts; with several near names one is shown.
- **Options.** A) a hint only within the written schema; B) also search other schemas (`shop.orders` written as `public.orders`). Took A: the typo the review found is in the table name, and a cross-schema search costs a walk over every schema on each miss. Prior art: PostgreSQL's own `HINT: Perhaps you meant to reference the column …` for a misspelt column ([errorMissingColumn, parse_relation.c](https://github.com/postgres/postgres/blob/master/src/backend/parser/parse_relation.c)); dbtyper's STMT-19 hint uses the same one-edit rule.
- **Not changed.** An unqualified unknown table (2200 without a hint).
- **Cost.** tsconfig.test.json without the new test: 23,978,882 → 23,978,213 instantiations; with it 23,978,962.

## 2026-12-09 TypeScript everywhere, .js/.ts only (#314, tooling)

- **Converted.** scripts/gen-chain-stress.ts and scripts/gen-param-stress.ts (strict types, run with node's type stripping; covered by the root tsconfig.json `**/*.ts`, so `typecheck` checks them); the sqlite examples' `migrations/*.do.*.ts` (their runner imports the modules itself, no glob) and test/full/migrations.data.1/_.do._.ts (imported by index.ts).
- **Kept eslint.config.js.** ESLint 10.15 loads a `.ts` config only with jiti, or with `--flag unstable_native_nodejs_ts_config` (an unstable flag that every editor integration and every `eslint` call would need). No new dependency and no unstable flag for one config file.
- **Kept `*.do.*.js` in examples/typed-postgres and examples/nest-postgres:** postgrator globs `migrations/*.do.*.js` and RUN-22 pins that pattern. **Kept test/runtime/migration-modules/002.do.users.js:** it is the fixture of the .js migration module test (RUN-4).
- **Prettier.** `prettier --write .` changed nothing outside the two new .ts scripts, so there is no format commit; .git-blame-ignore-revs holds no SHA yet.

## #324 review cleanups (packaging, messages, stream fallback)

- **Packaging.** `exports` use `default` after `types` (so `require()` of the ES modules works on Node >= 22.13) and export `./package.json`; `files` ships only the docs README links (ERROR_CODES, SUPPORTED-SQL, DYNAMIC-QUERIES, MIGRATIONS), asserted by `check:packaging`; `typescript >=5.4` is an optional peer. LICENSE is not added (the owner picks the name). The empty type-only `.js` files stay.
- **`stream` without the driver's own `stream`** cannot tell "no rows" from `[]`; a data or schema statement without RETURNING (first word insert, update, create, …) that gives `[]` rejects with the 3501 text (`isStatementWithoutRows`). A statement that returned rows is never rejected.
- **Messages** (codes unchanged, EREG-3): 1106 names the likely cause (an unsupported form in the list), 2509 says null is not accepted and what to write, run-time "Missing SQL parameter" says to pass the key and use null for SQL NULL.

## RUN-4: migration modules may be TypeScript (#324)

Spec 52fbc17: `.ts` or `.js` callers alike. The `.js`-only throw under `DBTYPER_TEST_MIGRATIONS` is removed from shipped code (the core no longer imports `node:path` / `node:url`); `migration()` returns its argument. A `.js` and a `.ts` module are both tested in test/runtime/run-4-migration-function.test.ts.

## 2026-12-09 `current_setting(name, true)` is nullable (#318, track A; bug, PGT-45)

- **What.** With `missing_ok` PostgreSQL returns NULL for a setting that does not exist ([System administration functions](https://www.postgresql.org/docs/current/functions-admin.html#FUNCTIONS-ADMIN-SET)); the one-argument form raises an error, so it stays non-null. The two-argument form is its own catalog row, `"current_setting/2"` with nullability `null` (the `name/N` key of the row grammar, function-catalog.ts), so no new nullability name is needed. A literal `false` as the second argument is typed nullable too (sound, rare). The second parameter is typed `boolean` (CORE-6).

## 2026-12-09 `first_value` / `last_value` over a frame that may be empty (#320, track A; bug, PGT-33, SQLT-51)

- **What.** A frame that does not reach the current row (`rows between 1 following and 2 following`) can hold no row, and then both functions return NULL for a NOT NULL column (run-time values in #320; [PostgreSQL window frames](https://www.postgresql.org/docs/current/sql-expressions.html#SYNTAX-WINDOW-FUNCTIONS), [YugabyteDB on first_value / last_value and the frame](https://docs.yugabyte.com/stable/api/ysql/exprs/window_functions/function-syntax-semantics/first-value-nth-value-last-value/)). The window parser now records `empty_frame` on the spec (src/parser/parse-window-spec.ts): a start bound `FOLLOWING`, an end bound `PRECEDING`, or `EXCLUDE CURRENT ROW` / `EXCLUDE GROUP` (`EXCLUDE TIES` and `NO OTHERS` keep the current row). The rows of both functions get the nullability name `frame` (read as `args` by the catalog), and `FrameNullable` (src/parser/window-frame-nullability.ts) makes the result of a call with such a row nullable when its frame may be empty. Both dialects, one rule. The check sits on the window-call resolver in resolve-expression.ts rather than inside the catalog reader, so that it does not touch the lines the held branches (aggregate-nullability, typed-json, user-functions, query-corpus-gaps) rewrite in resolve-function.ts and function-catalog-result.ts.
- **Why not "nullable whenever there is a frame".** The issue's simplest rule would type the common `last_value(x) over (… rows between unbounded preceding and unbounded following)` as nullable; the bound directions are already parsed, so the precise rule costs nothing.
- **Named windows.** The resolver does not see the WINDOW clause (it is read after the select list), so `OVER w` and `OVER (w …)` without a frame of their own are typed as if the frame may be empty (sound; `first_value(x) over w` of a NOT NULL `x` is `T | null`). Following the window's frame would mean carrying the WINDOW definitions into the resolver.
- **Docs.** docs/SUPPORTED-SQL.md no longer says a frame changes no type.

## 2026-12-09 `round(x, n)`, `trunc(x, n)`, `mod`, `generate_series` by PostgreSQL's signatures (#321, track A; bug, PGT-29, PGT-32)

- **What.** PostgreSQL has `round` and `trunc` with a second argument only for `numeric` ([Mathematical functions](https://www.postgresql.org/docs/current/functions-math.html)), so `round(integer_col, 2)` is `numeric` (a string from postgres.js), not the argument's type. They are their own rows, `"round/2"` and `"trunc/2"` (the `name/N` key of the row grammar), result `numeric`, parameters `numeric` and `integer`. `mod` and `generate_series` take the common type of their arguments (`common`): `mod(integer, bigint)` and `generate_series(1, bigint_col)` are `bigint`, `mod(integer, numeric)` is `numeric` ([Set returning functions](https://www.postgresql.org/docs/current/functions-srf.html)). The one-argument `round` / `trunc` keep the argument's type (an integer argument is `double precision` in PostgreSQL; both are `number`).
- **Not done here.** `round(double precision, n)` does not exist in PostgreSQL and still compiles. A compile error needs a result code that can fail (function-catalog-result.ts), whose lines four held branches rewrite; it is the remainder issue.
- **SPEC-Q PGT-29.** PGT-29 says "`round`, `trunc`, `mod` → argument type", which is wrong for the two-argument `round` / `trunc` and for `mod` of unlike types. Options: A) PostgreSQL's signatures (two-argument `round` / `trunc` → `numeric`; `mod`, `generate_series` → common type); B) keep "argument type". Took A.

## 2026-12-09 SQLite NULL results: `/` and `%` by zero, math out of domain, a missing JSON path (#319, track A; bug, SQLT-35, SQLT-46, SQLT-49, SQLT-Q22 for now A)

- **What.** SQLite returns NULL where PostgreSQL raises an error ([SQLite expressions](https://www.sqlite.org/lang_expr.html), [math functions](https://www.sqlite.org/lang_mathfunc.html); [JSON functions](https://www.sqlite.org/json1.html)). Per the spec answer of SQLT-Q22 (spec f415700): `/` and `%` are nullable unless the divisor is a non-zero number literal (`7 / 2`, `x % 2`, `x / -2`, `x / 1e3` stay as they were); `%` casts its operands to integers, so there only a non-zero integer literal is safe (`x % 0.5` is nullable); `sqrt`, `pow`, `power`, `ln`, `log`, `log10`, `log2`, `mod` are nullable (rows `null`); `json_type` and `json_array_length` with a path are nullable (their own rows `json_type/2`, `json_array_length/2`).
- **How.** A new dialect fact `zeroDivisor` (`"error"` PostgreSQL, `"null"` SQLite; DLCT-4). The parser marks a `/` or `%` node whose divisor may give NULL (`zero_null`, src/parser/zero-divisor.ts); such a `/` ends the `*` / `/` run (it is its own node over the run so far, so the mark never sits deep inside a balanced chain), and the resolver makes a marked node's result nullable. `*` and `/` stay one node kind (`mul`), so the walkers that read operands (parameters, grouping, nullability) need nothing new.
- **Not covered.** `sign('abc')` and `unicode('')` also give NULL in SQLite; SQLT-46 / SQLT-44 keep them non-null (not part of the answer).

## 2026-12-10 `array_agg` elements follow the argument's nullability (#325, track A; PGT-27, PGT-Q14 for now B)

- **What.** `array_agg(b.x)` over a LEFT JOIN returns `{NULL}` for a row of `a` without a match ([Aggregate functions](https://www.postgresql.org/docs/current/functions-aggregate.html): array_agg collects its inputs, nulls included). The result code `array-of-arg` (function-catalog-result.ts) no longer strips the element's nullability: a nullable argument (also through an outer join) gives `readonly (X | null)[]`, a NOT NULL one `readonly X[]`. `unnest` of such an array is nullable in turn.
- **Partly done.** Both PGT-27 Checks also expect the array itself to be non-null under GROUP BY; that is CORE-30, built on the held feat/aggregate-nullability (#269). The tests check the elements only, so they hold before and after that branch merges.
- **Held branches.** The change is one line of `ResultShape`, which feat/user-functions rewrites: a small conflict, noted in lead/held-conflicts.md.

## 2026-12-09 CASE and ARRAY[] take PostgreSQL's common numeric type (#316, track A; bug, PGT-3, EXPR-20)

- **Finding.** On PostgreSQL a CASE and an `ARRAY[…]` took their first branch's / element's type: `case when … then qty else big end` was `number` while postgres.js returns a string (PGT-3; checked with `pg_typeof` on PostgreSQL 17: `numeric`, `bigint`, `bigint[]`, `real` for numeric with real).
- **Rule.** PostgreSQL's [UNION, CASE and related constructs](https://www.postgresql.org/docs/current/typeconv-union-case.html): within the numeric category the candidate moves to a type the others convert to implicitly, i.e. the widest of the numeric hierarchy, wherever it stands. That is the dialect's `numericOrder` row (DLCT-4) that arithmetic and `greatest` / `least` already read (#153); `WiderNumeric` (new src/parser/common-numeric-type.ts) applies it in `MergeCaseThenAccum` and `UnifyArrayElementTypes`. Other categories stay as they were: their TS types do not differ (text kinds are `string`, date / timestamp kinds `Date`). In SQLite (no conversion) every numeric branch is `number` either way.
- **Also.** An `ARRAY[…]` element is nullable when any element is (it kept the first element's nullability).
- **COALESCE not in this delivery.** Its row code `first-value` is resolved in `ResultShape` (function-catalog-result.ts), which the held branches feat/user-functions and feat/typed-json both rewrite (typed-json wraps the same `first-value` line for JSON-8), so touching it adds conflicts the night-hold rule forbids; the remainder issue carries it.
- **Research.** Other tools leave this to the user: sqlc trusts COALESCE's first argument and asks for casts ([sqlc#1663](https://github.com/sqlc-dev/sqlc/issues/1663)); the PostgreSQL docs warn that the result is not always the first argument's type ([functions-conditional](https://www.postgresql.org/docs/17/functions-conditional.html)). Soundness first: the wider type is also the one the driver returns.

## 2026-12-10 RUN-51 covers template types with a `string`/`number` hole (#327, track A; bug, RUN-51, P-11)

- **What.** `RequireLiteralSql` tested `string extends Stmt`, false for `` `select … from ${string}.t` ``, so such SQL was parsed: the hole read as an empty name (`2207`), a `1121`, or a column `${number}` (`2300`); and a migration with a hole added tables that a query with another hole then matched silently (P-11; spike probes P5, P6, P10, P11, P23, Q1, Q2). Now any member of the SQL type that is `string` or holds a `${string}`/`${number}`/`${bigint}` hole is `2120` in `query`, `stream` and `.apply`; a template whose holes are literal types is a literal and stays typed (P1, P7).
- **How (cheap, never parsed).** `HasSqlHole<S>` = `{} extends Record<S, 0>` per union member: a pattern key makes an index signature (which `{}` satisfies), a literal key a required property; one mapped type, no walk over the text. `ParsedSql<Stmt>` replaces the SQL by plain `string` in every check and result type of the signatures (`CheckSqlValid`, `QueryParams`, `QueryReturnType`, `SqlSelectRowObject`, `ApplyStatements`), so a holed SQL takes the existing plain-`string` path: no parse, the schema of a holed `.apply` is unchanged, and the `RequireLiteralSql` in the true branch gives `2120`. `CheckSqlValidForStream` passes plain `string` through, so `stream` (and `GetStreamError`) give `2120` instead of `3501` (a plain `string` was `3501` before, too); the `Get*Error` helpers give `2120` like the signatures. The outer conditional of the signatures is unchanged (the 2026-12-01 note: an extra layer there hit TS2589 in `GetApplyError`/`GetQueryError`).
- **Cost.** `tsc -p tsconfig.test.json --extendedDiagnostics --singleThreaded`, same test files: 22,017,548 → 22,071,190 instantiations (+53,642, +0.24%; two `HasSqlHole` mapped types per call); the new test file adds 46,677.
- **Prior art.** Type-level SQL parsers ([kuindji/sql-type-parser](https://github.com/kuindji/sql-type-parser), [typed-sql](https://github.com/kuindji/typed-sql), which passes what it does not model through leniently) only see literal SQL and do not reject holes; kysely's `sql` tag makes runtime SQL an explicit opt-out (`sql.raw`), which here is `queryUntyped`/`streamUntyped` (RUN-13).

## 2026-12-09 A view follows DROP NOT NULL of the columns it reads (#315, track A; bug, SCHEMA-17)

- **Finding.** A view kept the nullability its columns had at CREATE VIEW. After `ALTER TABLE a ALTER COLUMN name DROP NOT NULL`, `select name from v` was still `string`, while both engines re-evaluate the view against the table and return NULL (review #324, run on node:sqlite 3.54.1).
- **Options.** A) keep per view column what it reads (`lineage`: the base columns `schema.table.column` its select-list expression reads, a view read replaced by that view's lineage) and widen the matching view columns on DROP NOT NULL; B) store the view's SQL text and re-resolve every view after each ALTER; C) widen every column of every view on any DROP NOT NULL. Took A (SPEC-Q SCHEMA-17). B breaks after a rename (PostgreSQL views follow a renamed column by OID; the stored text would name the old one) and puts the text of every view into the schema state, which `declaration: true` prints (#312). C is sound but makes `id` nullable in every view on any DROP NOT NULL.
- **Sound where it is not precise.** A read that is not followed column by column (a CTE or subquery in FROM, a set operation, a FROM function) is `?`, widened on any DROP NOT NULL. Only the select list counts: WHERE / ON / HAVING can only narrow (CORE-24), so a widened column may be wider than the engine's, never narrower. `count(…)` and `EXISTS` read nothing. Array elements widen too (`array[name]`). SET NOT NULL leaves views as they are (the view stays wider, as the issue says). RENAME COLUMN / RENAME TO rewrite the lineage like the FOREIGN KEY refs (#207), so the view still finds the column. A view read is kept in the lineage too (`schema.view.column`): CREATE [OR REPLACE] VIEW of a name other views read widens their columns at once (PostgreSQL follows the replaced view by OID; SQLite resolves a dropped and re-created view by name), found by the spec-compliance review. A view state without `lineage` (built by hand) counts as untracked.
- **Prior art.** SafeQL infers view column nullability from PostgreSQL's catalog, which does not trace a view column back to its table column, so its view columns come out nullable ([ts-safeql/safeql#192](https://github.com/ts-safeql/safeql/issues/192)); sqlc and pgtyped read the live catalog and have no migration chain to keep in step. dbtyper's chain is its own catalog, so it has to do what PostgreSQL's dependency tracking does.
- **Not covered.** SQLite's DROP TABLE + CREATE TABLE of a table that views read (SCHEMA-Q6 keeps such views; the re-created table's columns are not compared with the view's), and SQLite re-expanding `*` of a view after ADD COLUMN.
- **Cost.** tsconfig.test.json without the new test: 24,451,385 → 24,532,409 instantiations (+0.33%, the select-list walk and the reader check of every CREATE VIEW); with it 25,045,543.
- **Code.** src/core/jsql-view-lineage.ts (`JsqlDbWidenViews`, `JsqlDbRenameViewLineage`), src/parser/parse-select-lineage.ts (the select-list walk, only under `pendingView`, next to `WithViewUserTypes`), src/parser/parse-create-view.ts (`lineage` by position, so the column list and SQLite's folding keep it). Test: test/dialects/schema-17-view-drop-not-null-315.test-d.ts.

## 2026-12-09 RIGHT / FULL JOIN … USING: the left copy of a shared column is optional (#317, track A; bug, CORE-9, SEL-18)

- **Finding.** In `a RIGHT JOIN b USING (id)` and `a FULL JOIN b USING (id)`, `a.id` was typed non-null; it is NULL for every row of `b` without a match (review #324, node:sqlite 3.54.1; PostgreSQL the same). The left FROM item's column carried the merged column's nullability (CORE-9) so that the unqualified `id` could read it, and the qualified `a.id` read the same slot.
- **Fix.** The left FROM item keeps its own column, marked by the outer join like every other column of that side (SEL-18), and holds the merged column apart in `using` (src/parser/parser-scope.ts `UsingColumnsOf`, `UnqualifiedColumn`). An unqualified reference reads `using` (src/parser/resolve-column-ref.ts); `a.id`, `schema.a.id` and `a.*` read the item's own column. An inner join narrows both copies (CORE-25). A chained USING join takes the merged column as its left side. A WHERE on the unqualified name narrows the merged column only (`where id is not null` says nothing about `a.id` in a FULL join), src/parser/narrow-not-null.ts.
- **Chained USING joins.** The rebuilt entries wrote `hidden?:` (optional), which `HiddenColumnsOf` does not match, so a second join lost the first join's hidden right copy: `a right join b using (id) left join c using (id)` gave 3404 "Ambiguous unqualified column id". `hidden` and `using` are now written as required fields (also in `MarkOuterScope`, so a subquery sees the enclosing join's hidden copies too).
- **Review finding.** An inner USING join after an outer one narrowed `a.id` too (`a right join b using (id) join c using (id)`: `a.id` is still NULL for rows of b without a match); the item's own copy is now narrowed only where it is the merged column, i.e. where no earlier USING of it holds `using`. A bare `*` needs a single FROM item (SEL-6, 3401), so no `*` over a USING join reads `using`.
- **Fail-safe.** A scope rebuild that drops `using` falls back to the item's own column, which is never narrower than the merged one.
- **Cost.** tsconfig.test.json without the new test: 25,325,369 → 25,402,814 instantiations (+0.31%: the `using` field of joined and enclosing-level scope entries); with it 25,520,064.
- **Not researched.** Engine behaviour, checked on SQLite and in PostgreSQL's docs (USING: the output column is `COALESCE(a.id, b.id)` for FULL, the qualified columns stay the tables' own); no design choice beyond where the merged column lives.

## 2026-12-10 `undefined` for a nullable parameter, per driver (#333, track A; CORE-6, CORE-Q12)

- **Verified by running** (node 26.15, 2026-12-10; a throwaway postgres:17 container, removed): `update u set email = :e where id = :id` with `e: undefined`. better-sqlite3 (named and positional) and node:sqlite (named and positional) bind NULL; pg 8 (`pg.Client.query`) binds NULL (`node_modules/pg/lib/utils.js:52` "null and undefined are both null for postgres"); postgres.js (`sql.unsafe` with params) throws `UNDEFINED_VALUE` "Undefined values are not allowed" (`postgres/src/types.js:83` and `:259`; its `transform.undefined` option changes that, which dbtyper does not set, PGT-3).
- **Data fact.** `DriverConfig.bindsUndefinedAsNull?: true` (src/core/sql-driver.ts), `true` in `SqliteDriverConfig` (both SQLite drivers), absent in the PostgreSQL driver config (postgres.js, the only PostgreSQL driver dbtyper ships). `CheckParamValues` adds `undefined` to the accepted type only when the type accepts `null` and the flag is set (src/core/sql-query-types.ts `AcceptUndefinedAsNull`); otherwise 2509 as before. No dialect-name comparison (DLCT-4). A future `pg` driver sets the flag.
- **Prior art.** Not searched beyond the drivers' own source (the question is a driver fact, not a design choice).
- **Test.** test/full/core-6-undefined-as-null.test-d.ts (the spec's Check literally).

## 2026-12-10 A parameter key of a JSON operator is text / text[] (#332, track A; PGT-24, PGT-Q15)

- **Finding.** `data ->> $1`, `data ? $1` gave 2405 (langgraphjs trial, #331): PostgreSQL resolves the unknown operand of `->`, `->>`, `?` to `text` and of `#>`, `#>>`, `?|`, `?&` to `text[]` (the only candidates for an unknown right operand of these operators on json / jsonb).
- **Fix.** `JsonKeyParamProbe` (src/parser/function-catalog-operators.ts): when the left operand is json / jsonb and the right one an untyped parameter, the probe is found with the operator's key type (a table by operator, no dialect names; SQLite has no json type, so its `->` / `->>` keep their rows). Read in `ResolveCustomOp` next to the `||` probe.
- **Integer keys.** "An integer is also accepted for `->` / `->>` on an array" is read as the operand type: `data -> 0` and `data -> cast($1 as int)` were and stay accepted. An untyped parameter is text, as in PostgreSQL (a JS number bound there would be the key `"0"`, NULL on an array), so it is typed `string`, not `string | number`.
- **Prior art.** pgtyped and sqlc ask PostgreSQL (`PREPARE` / describe), so they get text / text[] for the same reason; nothing to choose beyond following the engine.
- **Cost.** tsconfig.test.json without the new test: 25,518,760 → 25,520,657 instantiations (+0.01%); with it 25,574,287.
- **Code.** src/parser/function-catalog-operators.ts, src/parser/resolve-operators.ts. Test: test/dialects/pgt-24-json-key-params-332.test-d.ts.

## 2026-12-10 Public CheckedSql / QueryRow / GetQueryError / DbtyperError (#336, track A; RUN-61, RUN-20, ERR-Q5, RUN-Q20)

- **Names and shape.** `CheckedSql<D, Sql, Params = {}>` is the `statement` parameter type of `db.query` (same `NoInfer`, `RequireLiteralSql`, so `function get<S extends string>(sql: CheckedSql<D, S>)` infers `S` from the argument and gives the same `error [dbtyper:2300]` text). `QueryRow<D, Sql, Params = {}>` is the element of `QueryReturnType` (one row; `never` for no-row statements and invalid SQL). Exported from src/index.ts with `GetQueryError` and `DbtyperError`; `GetStreamError` / `GetApplyError` stay internal (ERR-Q5 B). Code: src/core/sql-query-types.ts (the internals #337 reuses).
- **Params default.** In `CheckedSql` / `QueryRow` an empty `Params` (the default `{}`) is read as `null`, i.e. `query(sql)`, so SQL with a `:name` gives 1007 like `db.query(sql)` does.
- **SPEC-Q RUN-61: `GetQueryError<D, Sql, Params = {}>`.** Existing tests (test/dialects/param-check-lines-5-13-17-18-19.test-d.ts, test/integration/_/unknown-parameter_) pin that `GetQueryError<D, S>` (default `null`) gives 1007 for a `:a` and an explicit `{}` gives 2400. A default of `{}` cannot tell the two apart. Options: A) keep `GetQueryError`'s default `null` (also accepts `{}` explicitly); B) default `{}` and rewrite those tests; took A.
- **Prior art.** Not searched: the shape is dictated by the spec.
- **Cost.** tsconfig.test.json: 25,574,287 (main-track, with the #332 test) -> 25,727,697 with the new test file (the new file's own checks; no existing code path changed).

## 2026-12-10 A parameter path of SQLite's `->` / `->>` is typed (#335, track A; SQLT-36, SQLT-49, SQLT-10)

- **Finding.** `CAST(metadata AS TEXT) ->> ? = ?` gave 2405 on SQLite (langgraphjs checkpoint-sqlite trial): #332 typed JSON key parameters on PostgreSQL only, and its probe was gated on a json / jsonb left operand.
- **Fix.** The probe reads a new dialect fact `jsonKeyParams` (`{ left, keys }`: the left operand types it applies to, the key type per operator; PostgresJsonKeyParams, SqliteJsonKeyParams), so `JsonKeyParamProbe` has no dialect names (DLCT-4). SQLite has no JSON type, so any left operand counts; the key is the existing `json_key` type (`number | bigint | string`: a text path or label, or an integer array index, as SQLite accepts). The compared value (`->> ? = ?`) is typed by the `->>` row (any storage class, SQLT-10).
- **Integer vs text.** PostgreSQL resolves an untyped key to text (a bound number would be the wrong key), so there it stays `string`; in SQLite an integer binds as an index, so both are accepted.
- **Housekeeping.** `CommonSkippedStatementKeywords` moved from dialect.ts to statement-keywords.ts (dialect.ts stays under 400 lines).
- **Not researched.** No design choice beyond following the engine (SQLite JSON docs: `->` / `->>` take a text label/path or an integer index) and the #332 prior art.
- **Cost.** tsconfig.test.json without the new test: 25,688,304 → 25,690,941 instantiations (+0.01%); with it 25,732,382.
- **Code.** src/parser/function-catalog-operators.ts, sqlite-functions.ts, postgres-functions.ts, src/core/dialect.ts. Test: test/dialects/sqlt-36-json-key-params-335.test-d.ts.

## 2026-12-10 `querySync` / `streamSync` on synchronous drivers (#337, track A; SQLT-83, SQLT-Q23)

- **Data fact, not a dialect check.** `DriverConfig.synchronous?: true` (src/core/sql-driver.ts), `true` in `SqliteDriverConfig`, absent in the PostgreSQL config. `DataBase<Db, Config>` is `DataBaseAsync & SyncMethodsOf<Db, Config>` (src/core/sql-database-sync.ts): with the flag the database has `querySync` / `streamSync` with the same check types as `query` / `stream` (RUN-5, RUN-51, RUN-12), without it the keys do not exist (DLCT-4: no dialect name is compared).
- **Drivers.** `SqlDriver` gains optional `querySync` / `streamSync`. The SQLite adapter's `query` / `stream` are now thin async wrappers over the same sync functions (one code path, SQLT-5 unchanged). `createDriver<Config>` requires `querySync` when `Config` says `synchronous: true` (a sync database whose driver cannot run synchronously would otherwise only fail at run time); `streamSync` is optional and falls back to iterating `querySync`'s rows, with the same RUN-12 check as `stream`'s fallback.
- **Run time matches the type.** `database()` adds `querySync` / `streamSync` (`addSyncMethods`, src/core/sql-database-sync.ts) only when its driver has `querySync`, so `"querySync" in pgDb` is false.
- **`streamSync` on a statement without rows** throws at the call (as `stream` rejects at its await), not at the first `next()`.
- **Prior art.** Kysely has no sync path over better-sqlite3 ("There's no way to do that", https://answeroverflow.com/m/1277010580913262814; the suggested workaround is to compile with Kysely and run with better-sqlite3 by hand); ts-sql-query ships a separate synchronous query runner for better-sqlite3 (https://ts-sql-query.readthedocs.io/en/latest/advanced/synchronous-query-runners/); Drizzle has sync `.all()` / `.get()` on better-sqlite3 (cited by the spec). Same need, same answer: sync methods only where the driver is sync.
- **Declaration emit (#312).** A PostgreSQL database's type collapses to `DataBaseAsync<…>` (`X & {}` is `X`), so the entry exports `DataBaseAsync` too.
- **Cost.** tsconfig.test.json: 25,770,994 (main-track e0c6cd44) → 25,829,018 with the new test (+0.23%).
- **Test.** test/runtime/sqlt-83-sync-api.test.ts (every clause of Check SQLT-83, both drivers, plus bigint mode and `createDriver`).

## #334 set-returning JSON functions check their argument (PGT-45, 3651)

The catalog dialect fact `functionCatalog.argTypes` lists, per function, the type its first argument must have (`PostgresArgTypes`: jsonb for `jsonb_*`, json for `json_*`; PGT-Q23 B, PostgreSQL has no implicit cast between them); one check (`ArgTypeCheck`, function-catalog-argtypes.ts) reads it, so no function names are compared. An untyped string literal, NULL and an unknown-typed parameter are accepted (PostgreSQL resolves an `unknown` literal to the needed type). The `*_each` forms come with the FROM-function work of feat/correlated-subqueries.

## 2026-12-10 SQLite CREATE INDEX cost: findings only, no change (#326, track A; not spec-derived)

- **Bench** (instantiations only, TS 6.0.3; a chain of N CREATE TABLE of 5 columns, then 40 CREATE INDEX, one `.apply` each; per index = (with 40 − with 0) / 40): 10 tables: SQLite 2,766, PostgreSQL 1,361; 40 tables: SQLite 3,144, PostgreSQL 1,376 (the 3.2k of #227). PostgreSQL skips the statement and keeps `Db`; SQLite (`trackedIndexes`, SQLT-74) parses the name and `ON table`, then rebuilds the table, `sets`, the schema, `schemas` and `Db`.
- **Where SQLite's extra ~1.4k–1.8k goes** (10 tables; variants of `IndexAfterName`, src/parser/parse-index.ts): parsing name and `ON table` and the table lookup ~100 (no state change: 1,464); building the new state ~300 (computed and dropped: 1,762); the rest, ~1,000, comes after it, because every later step works on a new `Db`: the members of the new `FromEntries` objects are resolved when the next statement reads them (`FromEntries` 12.5k of the 110k of 40 indexes, `ReplaceProp` 5.7k, `JsqlDbGetSchema` + `JsqlSchemaGetData` 5k), and `apply` / `CheckSqlValid` / `ApplyStatements` / `SqlMigrations` are instantiated again for the new `Db` (~340 per step; every DDL statement in both dialects pays this, not only CREATE INDEX). The `sets` part grows with the tables of the schema (~13 per table: +378 per index from 10 to 40 tables). Profile: the alias profiler of reports/perf-267-harness.
- **Tried, not kept.** (1) `JsqlDbGetSchema` with `extends infer S extends JsqlSchemaShape` instead of `& JsqlSchemaShape`: +0.6% on the bench. (2) Upper bounds of a different home for the names, writer side only (no reader, no DROP TABLE / RENAME bookkeeping, no `database()` output): a `Db`-level union of `[schema, table, name]` saves 624 per index at 10 tables (23%) and 753 at 40 (24%); a schema-level union of `[table, name]` 12% / 17%. The readers (`INDEXED BY` in FROM, UPDATE, DELETE), DROP TABLE, ALTER TABLE … RENAME TO, CREATE TABLE after DROP and the flattened `database()` type would all have to read or fix a second copy of what #206 keeps on the table, so the net is below 20% and the change touches every path where table data moves. Not safe for a perf-only change.
- **Conclusion:** no safe change reaches 20% of the CREATE INDEX cost; nothing in the code changed. The cost is the general one of a new schema state (the `sets` rebuild of #227 plus the per-`Db` re-instantiation of the `apply` step), which CREATE TABLE / ALTER TABLE pay too; a cheaper state representation (#227) or a cheaper per-step `apply` would lower it for every DDL statement. `tsconfig.test.json`: 25,825,446 instantiations (main-track 50f445c8, unchanged).
