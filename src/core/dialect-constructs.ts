/**
 * The data of one-dialect constructs (DSEL-5, DSEL-6): which construct belongs to which engine, how a message names
 * it, and the keyword phrases that signal one. Rows only; the rules that read them are in dialect.ts.
 */

/**
 * Constructs that exist in one engine only (DSEL-5, DSEL-6). `name` is how the message names the construct, `hint`
 * the suggested replacement in the chain's own dialect ("" for none); `<next>` in a hint is replaced by the next
 * word of the SQL, upper-cased (`id::text` → `Use CAST(x AS TEXT)`).
 * The full PostgreSQL-only list is SQLT-53; rows are added by the issues that own them.
 */
export type DialectOnlyConstructs = {
	"pg-cast": { only: "postgres"; name: "`::` cast"; hint: "Use CAST(x AS <next>)" }
	"pg-positional-param": { only: "postgres"; name: "`$n` positional parameter"; hint: "Use ? or ?NNN" }
	"pg-dollar-string": { only: "postgres"; name: "Dollar-quoted string"; hint: "Use a single-quoted string" }
	"sqlite-backtick-ident": {
		only: "sqlite"
		name: "Backtick-quoted identifier"
		hint: 'Use a double-quoted identifier ("name")'
	}
	"sqlite-insert-or-replace": { only: "sqlite"; name: "INSERT OR REPLACE"; hint: "Use ON CONFLICT … DO UPDATE" }
	"sqlite-insert-or-ignore": { only: "sqlite"; name: "INSERT OR IGNORE"; hint: "Use ON CONFLICT DO NOTHING" }
	"sqlite-insert-or": { only: "sqlite"; name: "INSERT OR <conflict action>"; hint: "Use ON CONFLICT" }
	"sqlite-replace-into": { only: "sqlite"; name: "REPLACE INTO"; hint: "Use INSERT … ON CONFLICT … DO UPDATE" }
	// PGT-38 (#367): checked by their parsers, `@name` by the lexer
	"sqlite-virtual-table": { only: "sqlite"; name: "CREATE VIRTUAL TABLE"; hint: "" }
	"sqlite-view-if-not-exists": {
		only: "sqlite"
		name: "CREATE VIEW IF NOT EXISTS"
		hint: "Use CREATE OR REPLACE VIEW"
	}
	"sqlite-bracket-ident": {
		only: "sqlite"
		name: "`[name]` quoted identifier"
		hint: 'Use a double-quoted identifier ("name")'
	}
	"sqlite-at-param": { only: "sqlite"; name: "`@name` parameter"; hint: "Use :name or $n" }
	"sqlite-glob": { only: "sqlite"; name: "GLOB"; hint: "Use LIKE or ~" }
	"sqlite-autoincrement": { only: "sqlite"; name: "AUTOINCREMENT"; hint: "Use GENERATED … AS IDENTITY" }
	"sqlite-strict": { only: "sqlite"; name: "STRICT"; hint: "" }
	"sqlite-without-rowid": { only: "sqlite"; name: "WITHOUT ROWID"; hint: "" }
	"sqlite-limit-comma": { only: "sqlite"; name: "LIMIT m, n"; hint: "Use LIMIT n OFFSET m" }
	// SQLT-73: `INDEXED BY` / `NOT INDEXED` after a table in FROM, UPDATE and DELETE (parse-alias.ts)
	"sqlite-indexed-by": { only: "sqlite"; name: "INDEXED BY"; hint: "Omit it" }
	// SQLT-17: `<next>` is the serial type name as written
	"pg-serial": {
		only: "postgres"
		name: "<next>"
		hint: "SQLite has no serial types: use INTEGER PRIMARY KEY"
	}
	"pg-alter-column": {
		only: "postgres"
		name: "ALTER COLUMN"
		hint: "Rebuild the table (create, copy, drop, rename)"
	}
	"pg-add-constraint": { only: "postgres"; name: "ADD CONSTRAINT"; hint: "Declare it in CREATE TABLE" }
	// SQLT-53 (#76)
	"pg-array-ctor": { only: "postgres"; name: "`ARRAY[…]`"; hint: "Use json_array(…)" }
	"pg-array-type": { only: "postgres"; name: "Array type `T[]`"; hint: "Use a JSON TEXT column" }
	"pg-any-all-some": {
		only: "postgres"
		name: "`ANY`/`ALL`/`SOME` comparison"
		hint: "Use IN (…) or a subquery with EXISTS"
	}
	"pg-ilike": { only: "postgres"; name: "ILIKE"; hint: "In SQLite LIKE is already case-insensitive" }
	"pg-distinct-on": { only: "postgres"; name: "DISTINCT ON"; hint: "Use a window function or GROUP BY" }
	"pg-array-contains": { only: "postgres"; name: "`@>` operator"; hint: "Use json_each(…)" }
	"pg-array-contained": { only: "postgres"; name: "`<@` operator"; hint: "Use json_each(…)" }
	"pg-array-overlap": { only: "postgres"; name: "`&&` operator"; hint: "Use json_each(…)" }
	"pg-text-search": { only: "postgres"; name: "`@@` / `!!` operators"; hint: "Use an FTS5 table and MATCH" }
	"pg-vector-distance": {
		only: "postgres"
		name: "pgvector distance operators"
		hint: "Compute the distance in the application"
	}
	"pg-similar-to": { only: "postgres"; name: "SIMILAR TO"; hint: "Use LIKE or GLOB" }
	"pg-json-path": { only: "postgres"; name: "`#>` / `#>>` operators"; hint: "Use json_extract(x, path)" }
	// SQLT-37 (#436): SQLite takes OFFSET only after LIMIT; PostgreSQL keeps either order (SEL-32)
	"pg-offset-without-limit": { only: "postgres"; name: "OFFSET without a LIMIT before it"; hint: "" }
	"pg-limit-all": { only: "postgres"; name: "LIMIT ALL"; hint: "Omit LIMIT" }
	"pg-lateral": { only: "postgres"; name: "LATERAL"; hint: "Use a correlated subquery" }
	"pg-create-type": { only: "postgres"; name: "CREATE TYPE"; hint: "Use TEXT with a CHECK constraint" }
	"pg-drop-type": { only: "postgres"; name: "DROP TYPE"; hint: "" }
	"pg-create-schema": { only: "postgres"; name: "CREATE SCHEMA"; hint: "SQLite has no schemas" }
	"pg-create-extension": { only: "postgres"; name: "CREATE EXTENSION"; hint: "" }
	"pg-grant": { only: "postgres"; name: "GRANT"; hint: "SQLite has no users or privileges" }
	"pg-on-conflict-constraint": {
		only: "postgres"
		name: "ON CONFLICT ON CONSTRAINT"
		hint: "Use ON CONFLICT (columns)"
	}
	"pg-delete-using": { only: "postgres"; name: "DELETE … USING"; hint: "Use a subquery" }
	"pg-fetch-first": { only: "postgres"; name: "FETCH FIRST"; hint: "Use LIMIT" }
	// SEL-44: `<next>` is the lock strength
	"pg-locking-clause": { only: "postgres"; name: "FOR <next>"; hint: "SQLite has no row locks: omit it" }
	// #175: PostgreSQL DDL a SQLite chain accepted
	"pg-drop-list": { only: "postgres"; name: "DROP of a name list"; hint: "Use one DROP statement per name" }
	"pg-drop-cascade": { only: "postgres"; name: "CASCADE / RESTRICT"; hint: "" }
	"pg-create-or-replace": { only: "postgres"; name: "CREATE OR REPLACE"; hint: "Drop it and create it again" }
	"pg-materialized-view": { only: "postgres"; name: "MATERIALIZED VIEW"; hint: "Use a table or a view" }
	"pg-unlogged-table": { only: "postgres"; name: "UNLOGGED TABLE"; hint: "Use CREATE TABLE" }
	"pg-domain": { only: "postgres"; name: "DOMAIN"; hint: "Use the base type with a CHECK constraint" }
	"pg-alter-table-if-exists": { only: "postgres"; name: "ALTER TABLE IF EXISTS"; hint: "" }
	"pg-paren-view-query": {
		only: "postgres"
		name: "A parenthesized query after CREATE VIEW … AS"
		hint: "Drop the parentheses"
	}
	"pg-constraint-action": {
		only: "postgres"
		name: "RENAME / ALTER / VALIDATE CONSTRAINT"
		hint: "Rebuild the table (create, copy, drop, rename)"
	}
	"pg-alter-table-only": { only: "postgres"; name: "ALTER TABLE ONLY"; hint: "Use ALTER TABLE" }
	// #251: checked by the call parser (parse-function-call.ts)
	"pg-named-arg": { only: "postgres"; name: "Named argument `name => value`"; hint: "Pass the argument by position" }
	// PGT-51 (SQLT-53): checked by the call parser
	"pg-within-group": { only: "postgres"; name: "WITHIN GROUP"; hint: "" }
	// FN-56 (SQLT-53): `ARRAY(subquery)`
	"pg-array-subquery": { only: "postgres"; name: "`ARRAY(subquery)`"; hint: "Use json_group_array in a subquery" }
	// #250, #281: tagged by the lexer (`at time zone` where the lexer fact `atTimeZone` is false): `at` is no keyword
	"pg-at-time-zone": {
		only: "postgres"
		name: "AT TIME ZONE / AT LOCAL"
		hint: "Store UTC and convert in the application"
	}
	"pg-alter-table-owner": { only: "postgres"; name: "OWNER TO / ROW LEVEL SECURITY"; hint: "" }
	"pg-column-if-exists": { only: "postgres"; name: "IF [NOT] EXISTS on a column"; hint: "" }
	// PGT-49, PGT-50 (SQLT-18, SQLT-53): partitioned tables and storage options
	"pg-partition": { only: "postgres"; name: "PARTITION BY / PARTITION OF"; hint: "" }
	"pg-attach-partition": { only: "postgres"; name: "ATTACH / DETACH PARTITION"; hint: "" }
	"pg-inherits": { only: "postgres"; name: "INHERITS"; hint: "" } // PGT-73
	"pg-table-storage": { only: "postgres"; name: "WITH (…) / WITHOUT OIDS / TABLESPACE"; hint: "" }
	"pg-alter-table-set-options": {
		only: "postgres"
		name: "ALTER TABLE … SET (…) / RESET (…) / SET TABLESPACE"
		hint: ""
	}
	// SEL-50 (#407): checked by the GROUP BY parser (parse-select-grouping-sets.ts) and, for the call, by its
	// `SqlitePgOnlyFunctions` row (`rollup`, `cube`, `grouping` are no keywords, so no phrase of the monad sees them)
	"pg-grouping-sets": { only: "postgres"; name: "ROLLUP / CUBE / GROUPING SETS"; hint: "" }
	"pg-grouping-call": { only: "postgres"; name: "grouping()"; hint: "" }
	"pg-default-expression": {
		only: "postgres"
		name: "DEFAULT expression without parentheses"
		hint: "Write DEFAULT (expression)"
	}
}

export type DialectConstruct = keyof DialectOnlyConstructs

/**
 * Keyword phrases (1–3 lower-case words) that are a one-dialect construct, checked by the parser monad when it reads
 * the phrase's first token; the longest phrase wins. `<next>` in a hint is the word after the phrase.
 */
type DialectPhrases = {
	"::": "pg-cast"
	"insert or replace": "sqlite-insert-or-replace"
	"insert or ignore": "sqlite-insert-or-ignore"
	// #239: only a conflict action makes `INSERT OR` SQLite's; `INSERT OR UPDATE` is a PostgreSQL trigger event (PGT-21)
	"insert or abort": "sqlite-insert-or"
	"insert or fail": "sqlite-insert-or"
	"insert or rollback": "sqlite-insert-or"
	"replace into": "sqlite-replace-into"
	"add constraint": "pg-add-constraint"
	"add primary key": "pg-add-constraint"
	"add unique": "pg-add-constraint"
	"add foreign key": "pg-add-constraint"
	"add check": "pg-add-constraint"
	// SQLT-53 (#76). Constructs that need parser context (`ANY`, `DISTINCT ON`, `DELETE … USING`, type names) are checked by their parsers.
	"array [": "pg-array-ctor"
	"array (": "pg-array-subquery"
	"[ ]": "pg-array-type"
	ilike: "pg-ilike"
	"@>": "pg-array-contains"
	"<@": "pg-array-contained"
	"&&": "pg-array-overlap"
	"@@": "pg-text-search"
	"!!": "pg-text-search"
	"<->": "pg-vector-distance"
	"<#>": "pg-vector-distance"
	"<=>": "pg-vector-distance"
	"<+>": "pg-vector-distance"
	"<~>": "pg-vector-distance"
	"<%>": "pg-vector-distance"
	"similar to": "pg-similar-to"
	"limit all": "pg-limit-all"
	"#>": "pg-json-path"
	"#>>": "pg-json-path"
	lateral: "pg-lateral"
	"create type": "pg-create-type"
	"create schema": "pg-create-schema"
	"drop type": "pg-drop-type"
	"create extension": "pg-create-extension"
	grant: "pg-grant"
	"conflict on constraint": "pg-on-conflict-constraint"
	"fetch first": "pg-fetch-first"
	"fetch next": "pg-fetch-first"
	"create or replace": "pg-create-or-replace"
	"create materialized": "pg-materialized-view"
	"drop materialized": "pg-materialized-view"
	"create unlogged": "pg-unlogged-table"
	"create domain": "pg-domain"
	"drop domain": "pg-domain"
	"alter table if": "pg-alter-table-if-exists"
	"alter table only": "pg-alter-table-only"
}

type PhraseHead<P> = P extends `${infer Head} ${string}` ? Head : P

/** First words of {@link DialectPhrases}: only these tokens pay for the lookahead. */
export type DialectPhraseHeads = PhraseHead<keyof DialectPhrases>

type MultiWordHead<P> = P extends `${infer Head} ${string}` ? Head : never

/** First words of the phrases of two or three words: only these tokens read the word after them (#235). */
export type LongPhraseHeads = MultiWordHead<keyof DialectPhrases>

type ThreeWordStart<P> = P extends `${infer W1} ${infer W2} ${string}` ? `${W1} ${W2}` : never

/** The first two words of the phrases of three words: only these read a third word (#235). */
export type ThreeWordPhraseStarts = ThreeWordStart<keyof DialectPhrases>

/** The construct of the phrase `P`, or `never` when `P` is no phrase. */
export type DialectPhraseConstruct<P extends string> = P extends keyof DialectPhrases ? DialectPhrases[P] : never

/**
 * SQLT-57: the option names of an FTS5 table (`name = value` in `USING fts5(…)`; the values are not checked).
 * `tokendata` needs SQLite 3.45, `locale` and `contentless_unindexed` 3.47, above the SQLT-1 floor: they are accepted
 * as on a current SQLite, and an older one rejects the CREATE when the migration runs (as for the JSONB functions,
 * SQLT-82).
 */
export type Fts5Options =
	| "content"
	| "content_rowid"
	| "tokenize"
	| "prefix"
	| "columnsize"
	| "detail"
	| "contentless_delete"
	| "contentless_unindexed"
	| "locale"
	| "tokendata"
