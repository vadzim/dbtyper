/**
 * Dialect seam: which SQL engine a migration chain speaks, and which syntax belongs to one engine only.
 * Spec DSEL-1, DSEL-3, DSEL-5, DSEL-6, DSEL-7, DSEL-11; #51 (track A).
 *
 * Decision (#51, also in DECISIONS.md):
 * - The dialect is a field of the driver's type-level config (`DriverConfig["dialect"]`), never a separate setting
 *   (DSEL-1, DSEL-8). It reaches the type-level parser as one extra flag in the lexer's `Syntax` string union
 *   (`dialect:postgres` / `dialect:sqlite`, see {@link ParserSyntaxOf}), so no parser signature changes: every parser
 *   already carries `Syntax` inside the parser monad.
 * - Dialect facts are DATA in this module, not conditions spread over parser files. A construct that exists in one
 *   engine only is one row of {@link DialectOnlyConstructs}; a dialect is one row of {@link Dialects}. Later issues
 *   (SQLT-53 list, SQLite type names, PostgreSQL catalogs) add rows here, and ask {@link DialectOnlyError}
 *   "is construct X allowed under this Syntax?" where the construct is recognised.
 * - The check runs in the token stream, not in the parsers: the lexer tags one-token constructs (`$1`, `$$…$$`,
 *   backticks), the parser monad matches keyword phrases of {@link DialectPhrases} (`::`, `INSERT OR …`) when it
 *   reads their first word. The first other-dialect error is recorded in the monad, the token is still read
 *   normally (parsing goes on, so the error is not lost in parser recovery, STMT-Q3), and the end-of-text token
 *   carries the error to `ApplyStatements`, which reports it before any parser error: it is the root cause.
 *   No parser file needs a dialect condition for this, and later rows cost nothing to the parsers.
 *   A construct that only context can recognise (a type name, `DISTINCT ON`) is checked by its parser with
 *   {@link DialectOnlyError} on `Syntax` and returns the error directly.
 * - Dialect files only add or remove (DSEL-11): a construct is either accepted with the shared meaning or rejected
 *   with an other-dialect error; there is no per-dialect reinterpretation here.
 * - Without a dialect flag (low-level parser tests that call `CreateParserMonad`/`ApplyStatements` directly), or with
 *   both flags, nothing is gated: that is dialect-neutral parsing, never reachable through `sqlMigrations`, which
 *   requires a driver with exactly one declared dialect.
 */

import type { Errors } from "../dbtyper-error.ts"
import type { PostgresOperandRules, SqliteOperandRules } from "../parser/postgres-operand-rules.ts"
import type { PostgresPgvectorFunctions } from "../parser/postgres-pgvector-functions.ts"
import type { PostgresTextSearchFunctions } from "../parser/postgres-text-search-functions.ts"
import type { SqlitePgvectorHints } from "../parser/sqlite-pgvector-hints.ts"
import type { SqliteTextSearchHints } from "../parser/sqlite-text-search-hints.ts"
import type {
	PostgresFromFunctions,
	PostgresFunctions,
	PostgresNamedParams,
	PostgresJsonKeyParams,
	PostgresOperators,
	PostgresSqliteOnlyFunctions,
	PostgresTableFunctions,
} from "../parser/postgres-functions.ts"
import type {
	SqliteFunctions,
	SqliteJsonKeyParams,
	SqliteOperators,
	SqlitePgOnlyFunctions,
	SqliteTableFunctions,
} from "../parser/sqlite-functions.ts"
import type {
	CommonSkippedStatementKeywords,
	PostgresSkippedForms,
	SqliteSkippedForms,
} from "../parser/statement-keywords.ts"
import type {
	PostgresJsonValues,
	PostgresNumericOrder,
	PostgresTypeNameWords,
	SqliteJsonValues,
	SqliteNameKeywords,
	SqliteNumericOrder,
} from "./dialect-types.ts"
import type { PostgresTypeMap } from "../postgres/postgres-type-map.ts"
import type { PostgresSystemSchemas, SqliteSystemTables } from "./dialect-system-tables.ts"
import type { Fts5Options } from "./dialect-constructs.ts"
import type { PostgresOnlyStatementKeywords } from "./dialect-statement-facts.ts"
import type { PostgresTransactionOptions, SqliteTransactionOptions } from "./transaction-options.ts"

/** The engines dbtyper types SQL for (DSEL-1). */
export type DialectName = keyof Dialects

/**
 * One row per dialect. `title` is how messages name the engine; `onlyError` is the error raised when SQL of a chain
 * of ANOTHER dialect uses a construct that only this dialect has (DSEL-7: own codes, distinct from syntax errors);
 * `initialSchemas`: the schemas a new chain starts with: "public" = PostgreSQL's `public` (SCHEMA-27; a `defaultSchema`
 * other than `public` must still be created, SCHEMA-3), "main" = SQLite's `main` (the default) and `temp` (no CREATE SCHEMA,
 * SQLT-25).
 * Type facts (SQLT-6…SQLT-17, #67, #180): `declaredTypes` "named" = a declared type name is the type (PostgreSQL), "affinity" =
 * the name only decides an affinity (SQLite, `SqliteTypeKey`): the one rule fact, read only by the type-name rows of
 * dialect-types.ts; `typeNameWords`: which words a type name of several words may go on with (a table of the name so
 * far → the next words, {@link PostgresTypeNameWords}; "any" = every identifier joins, SQLT-6); `userTypes`: CREATE TYPE /
 * DOMAIN names are types and a type name may be schema-qualified (PGT-13, PGT-22); `valueMismatch`: the error for an
 * INSERT / UPDATE value that does not fit its column ("incompatible" = the value type is incompatible, "storage-class" =
 * the column's storage class is named, SQLT-43; a NUMERIC-affinity column takes any value: `comparisonClasses`, SQLT-7);
 * `textAssignable`: the comparison classes whose values may be assigned to a text column (INSERT, UPDATE, DEFAULT;
 * PostgreSQL's I/O conversion to a string type is an assignment cast, #243: uuid, date/time and enum values; numbers
 * and booleans stay 2507 per DML-9's Check; SQLite: none, SQLT-43);
 * `pkImpliesNotNull`: PRIMARY KEY makes a column
 * NOT NULL (CORE-1; SQLite: only for INTEGER PRIMARY KEY, STRICT and WITHOUT ROWID tables, SQLT-14);
 * `rowidTables`: tables have the `rowid` pseudo-columns (SQLT-15); `typelessColumns`: a column may have no type (SQLT-10).
 * DDL facts, one per rule (SQLT-18…SQLT-26, #70; DLCT-4): `tempObjects`: the `temp` schema is searched first for an unqualified
 * name and `CREATE TEMP`, `CREATE TRIGGER … BEGIN … END` exist (SQLT-23, SQLT-25); `schemaStatements`: `CREATE`/`DROP SCHEMA`
 * exist (SQLT-26); `unsupportedStatements`: first words of statements that are always an error (ATTACH, DETACH, SQLT-24);
 * `constraintOnConflict`: `ON CONFLICT <action>` may follow a column or table constraint, `ASC`/`DESC` a primary key
 * (SQLT-18); `shortGenerated`: the short `AS (…)` generated column (SQLT-18); `currentDatetimeType`: type of
 * `CURRENT_DATE`/`CURRENT_TIME`/`CURRENT_TIMESTAMP` in a DEFAULT ("typed" = date/time/timestamp, "any" = any column may
 * default to them, SQLT-19); `addColumn`: "full" = `ADD COLUMN` takes the full column definition and a `, <action>` may
 * follow, "restricted" = PRIMARY KEY, UNIQUE and NOT NULL without a default are errors and the definition ends the
 * statement (SQLT-20, SQLT-21); `alterColumn`: "full" = every `ALTER [COLUMN] c` action, "not-null" = only
 * `SET NOT NULL` and `DROP NOT NULL` (SQLite 3.53 and later; any other is the `pg-alter-column` error, #195);
 * `stringColumnNames`: a single-quoted string where a column definition (CREATE TABLE, ADD COLUMN, INSERT column list, SQLT-68) names its column is
 * the name (SQLite's legacy rule, `'order' INTEGER`, #195); `bareNameDefault`: `DEFAULT name` (one unqualified
 * identifier) is the text default 'name' (SQLite, #195; PostgreSQL rejects a column reference there);
 * `defaultConstraintNames`: a constraint written without `CONSTRAINT name` is tracked under the name the engine gives
 * it (PostgreSQL's `<table>_<columns>_key`, `DefaultConstraintName`, #207; SQLite has no named-constraint statements);
 * `dropReferencedColumn`: what dropping a column another table's FOREIGN KEY references does (or a table, SCHEMA-32, #210) ("cascade" = an error
 * without CASCADE, which drops the constraint, PostgreSQL, #207; "keep" = nothing, SQLite).
 * Corpus facts (spec PR #37): `checkedReferences`: a REFERENCES target must exist (CORE-17; SQLite: never checked, SQLT-76);
 * `textDefaultTypes`: column types whose DEFAULT may be TEXT though an INSERT value may not (SQLite, SQLT-77);
 * `commaJoinScope`: the ON of a JOIN after a `,` item sees its own join chain ("group", PostgreSQL) or every item to
 * its left ("all", SQLite; SEL-43); `returningFromItems`: RETURNING of `UPDATE … FROM` reads the FROM items (DML-22).
 * `systemTables`: the built-in read-only tables a FROM may name ({@link SqliteSystemTables}, #255); `{}` = none.
 * `systemSchemas`: the built-in read-only schemas and their typed views ({@link PostgresSystemSchemas}, #364); `{}` = none.
 * Function facts (SQLT-44…SQLT-52, #76; #175): `functionCatalog` is the dialect's function data ((`FunctionCatalogFacts` of dialect-statement-facts.ts)):
 * `rows` the table of functions (`PostgresFunctions`, `SqliteFunctions`; grammar and resolver helpers in
 * function-catalog.ts), `tables` the columns of each table-valued function (a row of kind "table", a FROM item only:
 * SQLite's `json_each` / `json_tree`, SQLT-69…SQLT-72; PostgreSQL's `jsonb_each` …, PGT-54), `hints` the table of names the OTHER dialect has and this one lacks, with a replacement ("" for
 * none), `anyType` the type name that stands for "any type", `unlikeTypes` what the common type of two unlike,
 * non-numeric types is ("first" = the first one, "any" = `anyType`), `sum` the result of `sum` per argument type
 * (`else` for the types not listed), `numericOrder` the dialect's {@link Dialects} fact of that name, `namedParams` the
 * parameter names a function takes in named notation (`name => value`, #251; a function not listed takes none),
 * `fromFunctions` the set-returning FROM functions with their column's name, or a table function's column order (PostgresFromFunctions, #286, PGT-53). The argument types a function takes are the `args` column of its row (function-catalog-arg-types.ts, #302, #334).
 * Declared functions (FN-36…FN-53): `functionTypeNames` the type names a declaration may use ("any": every name has an
 * affinity, SQLT-6); `createFunction`: `CREATE`/`DROP`/`ALTER FUNCTION` declare, remove and rename functions (else
 * `CREATE FUNCTION` is the other-dialect error with a hint, FN-53).
 * Operator and DML facts (SQLT-30…SQLT-43, #73): `operatorRows`: the operators whose result is not that of the shared
 * expression parser, as function rows over `[left, right]` (`SqliteOperators`, `PostgresOperators`, #281); `operandRules`: the operators typed by their operands (PGT-60, PGT-61, #377); `jsonKeyParams`: the type of an untyped parameter as the key of a JSON operator, and the left types it applies to (PGT-24, #335); `globRegexp`: the `GLOB`, `REGEXP` and `MATCH` (SQLT-59)
 * operators exist (`REGEXP` is always error 1917 until users can declare functions, SQLT-34, FN-Q1); `isOperand`: what may follow `IS [NOT]`
 * ("null" = only NULL as in the shared parser, "truth" = NULL, TRUE, FALSE or UNKNOWN (CORE-27), "value" = any value or `DISTINCT FROM`, null-safe, SQLT-33); `rowNullTest`:
 * a row value may be tested with `IS [NOT] NULL` (#281; SQLite: "row value misused"); `limitComma`:
 * `LIMIT offset, count` (SQLT-37); `bareDmlAlias`: the alias of an UPDATE / DELETE target may omit `AS` (SQLite: needs it, error 1309; DML-ALIAS).
 * Query facts (SQLT-67, #101): `groupByRule`: a grouped SELECT may only use grouped columns or aggregates outside
 * aggregates (PostgreSQL; SQLite allows bare columns next to an aggregate); `exprKeys` "name" = an unaliased function
 * call is keyed by its function name (SEL-8), "text" = every unaliased expression is keyed by its source text.
 * `copyFramedWindow`: a parenthesised window spec may start from a named window that has a frame clause (`OVER (w)`,
 * `OVER (w ORDER BY …)`, `w2 AS (w)`; SQLite) or that is error 4608 (PostgreSQL: write `OVER w`; FN-33, #214).
 * Statement facts (PGT-26): `dmlInCte`: `WITH x AS (INSERT | UPDATE | DELETE … RETURNING …)` is a typed CTE (SQLite: an error); `viewIfNotExists`: `CREATE VIEW IF NOT EXISTS` exists (SQLite, SQLT-22; PostgreSQL has it only for `OR REPLACE`);
 * `trackedIndexes`: `CREATE INDEX` / `DROP INDEX` names are kept on their table for `INDEXED BY` (SQLite, SQLT-74; parse-index.ts). `virtualTables`: the `CREATE VIRTUAL TABLE` modules that are typed, each with its option names (SQLite's FTS5, {@link Fts5Options}, SQLT-57; any other module is 1916, SQLT-64). `excludedUnqualified`: what an unqualified column in `ON CONFLICT DO UPDATE` reads ("ambiguous" = the target and `excluded` both, 3404, PostgreSQL; "target" = the target row, SQLite, #309).
 * `skippedStatements`: the first words of statements stepped over unchecked (STMT-18, STMT-19, #144); `skippedForms`: the
 * second words of `CREATE` / `ALTER` / `DROP` statements stepped over unchecked (the parsed ones are in statement-keywords.ts;
 * any other second word is an error, #158); `otherDialectForms`: the first words and the CREATE / ALTER / DROP second words
 * that only the OTHER dialect (`owner`) has: the other-dialect error (DSEL-7: a wrong engine is not a typo), see
 * {@link OtherDialectFormError}; `hints`: the hint such an error adds, per phrase (FN-53).
 * Number and date facts (#67, #153): `numericOrder`: the numeric types, widest first: arithmetic on two different ones
 * and the common type of function arguments give the one that comes first (PostgreSQL's numeric hierarchy; SQLT-35: REAL,
 * then NUMERIC, then INTEGER); `numberLiterals`: the type of a number literal with a fraction or an exponent (`fraction`),
 * of an integer literal beyond the 32-bit range (`big`; SQLT-35, PGT-35); `booleanType`: the type of TRUE/FALSE, of every comparison result and of a condition (SQLT-9:
 * SQLite has no boolean type, they are integers 0/1); `datetimeArithmetic`: `timestamp ± interval`, `date - date` are typed (PGT-31).
 * `comparisonClasses`: the type names whose comparison class (src/core/comparison-classes.ts) differs in this dialect:
 * SQLite's NUMERIC affinity (STRING, NUMBER, any unknown type name) holds text as well as numbers, so it is the class
 * "affinity", which compares with and is assigned from every class, and is a LIKE operand (#195).
 * `jsonValues`: the TS type of a value inside JSON per SQL type (JSON-1; `PostgresJsonValues`, dialect-types.ts).
 * `castHint`: the cast spelling the CORE-14 error (3506) suggests for a type without a TypeScript mapping.
 * `jsonColumnKind`: how the stale `jsonTypes` key error (2408, JSON-10) names the columns a key may name.
 * `positionalParamSign`: how messages spell positional parameter n: the sign before the number (`$1`, `?1`).
 * `listParamHint`: the list idiom error 2512 suggests (PARAM-23), around the column and the parameter: `[before, between, after]`.
 * Lexer facts (#116 item 2), the `lexer` object of a row, read by the lexer through {@link LexerFact} only:
 * `bracketIdents`: `[name]` is a quoted identifier; `atParams`: `@name` and `$name` are named parameters (SQLT-30); `questionParams`: `?` / `?NNN` are positional parameters (SQLT-30; DSEL-4, #196: elsewhere `?` is no parameter even if the driver's `syntax` lists `question-params`, see {@link ParserSyntaxOf});
 * `blobLiterals`: `X'..'` is a blob literal (SQLT-29); `foldQuoted`: quoted names match case-insensitively, so they are
 * lower-cased (SQLT-27); `joinStrings`: adjacent string literals `'a' 'b'` are one string (SQLite: they are not);
 * `keepWritten`: an identifier remembers how it was written, and every token its source text (SQLT-67, result keys);
 * `callableJoinWords`: `left(`/`right(` are function calls, not join keywords (PGT-28); `dollarStrings`: `$$…$$` strings exist; `nestedComments`: a block comment may hold another (PostgreSQL), else it ends at the first close (SQLite);
 * `escapeStrings`: `E'…'` strings exist, where a backslash escapes the next character (#246);
 * `atTimeZone`: `at time zone` and `at local` are one key token each (#250); without it `at` is always a word, and
 * `at time zone` tags it with the other-dialect construct `pg-at-time-zone` (#281: `select at local from e` is the
 * column `at` with the alias `local` there);
 * `transactionOptions`: the `options` of `db.transaction` (RUN-33 PostgreSQL, RUN-34 SQLite; src/core/transaction-options.ts).
 * `nameKeywords`: keywords of the lexer that are also unquoted names in this dialect, beyond the words PostgreSQL does
 * not reserve (SQLite's fallback keywords, #253); `reservedNames`: words this dialect does not take as unquoted names
 * though PostgreSQL does (SQLite: `syntax error`, #253). The token carries the mark ({@link NameMark}); `AsIdent` reads it.
 * (without a dialect flag, in low-level lexer tests, the PostgreSQL row applies).
 */
export type Dialects = {
	postgres: {
		title: "PostgreSQL"
		onlyError: Errors["POSTGRES_ONLY_SYNTAX"]
		initialSchemas: "public"
		systemTables: {}
		systemSchemas: PostgresSystemSchemas
		declaredTypes: "named"
		typeNameWords: PostgresTypeNameWords
		userTypes: true
		valueMismatch: "incompatible"
		textAssignable: "uuid" | "datetime" | `enum:${string}`
		pkImpliesNotNull: true
		rowidTables: false
		typelessColumns: false
		tempObjects: false
		schemaStatements: true
		unsupportedStatements: readonly []
		constraintOnConflict: false
		shortGenerated: false
		currentDatetimeType: "typed"
		addColumn: "full"
		alterColumn: "full"
		stringColumnNames: false
		bareNameDefault: false
		defaultConstraintNames: true
		dropReferencedColumn: "cascade"
		checkedReferences: true
		textDefaultTypes: never
		commaJoinScope: "group"
		returningFromItems: true
		functionCatalog: {
			rows: PostgresFunctions & PostgresTextSearchFunctions & PostgresPgvectorFunctions
			tables: PostgresTableFunctions
			hints: PostgresSqliteOnlyFunctions
			anyType: "unknown"
			unlikeTypes: "first"
			sum: {
				smallint: "bigint"
				integer: "bigint"
				real: "real"
				"double precision": "double precision"
				vector: "vector" // PGT-59: pgvector's `sum` keeps its type
				halfvec: "halfvec"
				sparsevec: "sparsevec"
				else: "numeric"
			}
			numericOrder: PostgresNumericOrder
			namedParams: PostgresNamedParams
			fromFunctions: PostgresFromFunctions
		}
		functionTypeNames: keyof PostgresTypeMap
		createFunction: true
		operatorRows: PostgresOperators
		operandRules: PostgresOperandRules
		jsonKeyParams: PostgresJsonKeyParams
		globRegexp: false
		numericOrder: PostgresNumericOrder
		numberLiterals: { fraction: "numeric"; big: "bigint" }
		booleanType: "boolean"
		datetimeArithmetic: true
		valuesDefault: true // PGT-63: DEFAULT as a VALUES cell, also for a generated column
		isOperand: "truth"
		rowNullTest: true
		limitComma: false
		bareDmlAlias: true
		groupByRule: true
		exprKeys: "name"
		copyFramedWindow: false
		comparisonClasses: {}
		jsonValues: PostgresJsonValues
		castHint: "`::text`"
		jsonColumnKind: "json/jsonb"
		positionalParamSign: "$"
		listParamHint: ["`", " = ANY(", ")`"]
		dmlInCte: true
		viewIfNotExists: false
		trackedIndexes: false
		virtualTables: {}
		transactionOptions: PostgresTransactionOptions
		schemaPlaceholder: "$schema" // RUN-52…RUN-59: the quoted name that stands for the schema of `withSchema` (none: never)
		excludedUnqualified: "ambiguous"
		zeroDivisor: "error" // #319: what `x / 0` and `x % 0` give ("null" = NULL, typed nullable, zero-divisor.ts)
		skippedStatements: readonly [...CommonSkippedStatementKeywords, ...PostgresOnlyStatementKeywords, "end"]
		skippedForms: PostgresSkippedForms
		otherDialectForms: {
			owner: "sqlite"
			statements: "pragma" | "attach" | "detach" // STMT-18, PGT-38 (#373): SQLite-only first words
			create: never
			alter: never
			drop: never
			hints: {}
		}
		lexer: {
			bracketIdents: false
			atParams: false
			questionParams: false
			blobLiterals: false
			foldQuoted: false
			joinStrings: true
			keepWritten: false
			callableJoinWords: true
			dollarStrings: true
			nestedComments: true
			escapeStrings: true
			atTimeZone: true
			nameKeywords: never
			reservedNames: never
		}
	}
	sqlite: {
		title: "SQLite"
		onlyError: Errors["SQLITE_ONLY_SYNTAX"]
		initialSchemas: "main"
		systemTables: SqliteSystemTables
		systemSchemas: {}
		declaredTypes: "affinity"
		typeNameWords: "any"
		userTypes: false
		valueMismatch: "storage-class"
		textAssignable: never
		pkImpliesNotNull: false
		rowidTables: true
		typelessColumns: true
		tempObjects: true
		schemaStatements: false
		unsupportedStatements: readonly ["attach", "detach"]
		constraintOnConflict: true
		shortGenerated: true
		currentDatetimeType: "any"
		addColumn: "restricted"
		alterColumn: "not-null"
		stringColumnNames: true
		bareNameDefault: true
		defaultConstraintNames: false
		dropReferencedColumn: "keep"
		checkedReferences: false
		textDefaultTypes: "integer" | "real" | "numeric"
		commaJoinScope: "all"
		returningFromItems: false
		functionCatalog: {
			rows: SqliteFunctions
			tables: SqliteTableFunctions
			hints: SqlitePgOnlyFunctions & SqliteTextSearchHints & SqlitePgvectorHints
			anyType: "any"
			unlikeTypes: "any"
			sum: { integer: "integer"; bigint: "integer"; else: "real" }
			numericOrder: SqliteNumericOrder
			namedParams: {}
			fromFunctions: {}
		}
		functionTypeNames: "any"
		createFunction: false
		operatorRows: SqliteOperators
		operandRules: SqliteOperandRules
		jsonKeyParams: SqliteJsonKeyParams
		globRegexp: true
		numericOrder: SqliteNumericOrder
		numberLiterals: { fraction: "real"; big: "integer" }
		booleanType: "integer"
		datetimeArithmetic: false
		valuesDefault: false
		isOperand: "value"
		rowNullTest: false
		limitComma: true
		bareDmlAlias: false
		groupByRule: false
		exprKeys: "text"
		copyFramedWindow: true
		comparisonClasses: { numeric: "affinity" }
		jsonValues: SqliteJsonValues
		castHint: "`CAST(x AS TEXT)`"
		jsonColumnKind: "JSON"
		positionalParamSign: "?"
		listParamHint: ["`", " IN (SELECT value FROM json_each(", "))` with JSON text"]
		dmlInCte: false
		viewIfNotExists: true
		trackedIndexes: true
		virtualTables: { fts5: Fts5Options }
		transactionOptions: SqliteTransactionOptions
		schemaPlaceholder: never
		excludedUnqualified: "target"
		zeroDivisor: "null" // SQLT-35
		skippedStatements: readonly [...CommonSkippedStatementKeywords, "pragma", "end"]
		skippedForms: SqliteSkippedForms
		otherDialectForms: {
			owner: "postgres"
			statements: PostgresOnlyStatementKeywords[number]
			create: Exclude<PostgresSkippedForms["create"][number], SqliteSkippedForms["create"][number]>
			alter: PostgresSkippedForms["alter"][number]
			drop: Exclude<PostgresSkippedForms["drop"][number], SqliteSkippedForms["drop"][number]>
			hints: { "CREATE FUNCTION": "Declare it in the functions map" } // FN-53
		}
		lexer: {
			bracketIdents: true
			atParams: true
			questionParams: true
			blobLiterals: true
			foldQuoted: true
			joinStrings: false
			keepWritten: true
			callableJoinWords: false
			dollarStrings: false
			nestedComments: false
			escapeStrings: false
			atTimeZone: false
			nameKeywords: SqliteNameKeywords
			reservedNames: "index" | "transaction" | "nothing" | "collate"
		}
	}
}

export type {
	ComparisonClassesOf,
	DbDialectOnlyError,
	DbDialectSyntax,
	DialectFact,
	DialectOnlyError,
	EffectOnlyFlag,
	IsSingle,
	LexerFact,
	NameMarkWords,
	OtherDialectFormError,
	OtherDialectTitle,
	ParserSyntax,
	ParserSyntaxOf,
	PlaceNamesFlag,
	SingleStatementFlag,
	SyntaxDialectFact,
	SyntaxWithoutLexerFact,
} from "./dialect-lookup.ts"
