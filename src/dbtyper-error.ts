import type { Dec, Tuple, TupleSize } from "./core/type-utils.ts"

export type Errors = {
	-readonly [K in keyof typeof errors]: {
		code: (typeof errors)[K]["code"]
		id: K
		msg: (typeof errors)[K]["msg"]
	}
}

type ErrorIds = keyof Errors

export type ErrorCodes = Errors[ErrorIds]["code"]

export type FormatError<ED extends ErrorDescription, Args extends ErrorArgs<ED>> = DbtyperError<
	ED["code"],
	JoinWithArgs<ED["msg"], Args>
>

/**
 * {@link FormatError} for an error description chosen generically (e.g. from a table row, src/core/dialect.ts),
 * where TypeScript cannot check the argument count; the caller keeps `Args` in step with the message.
 */
export type FormatErrorOf<ED extends ErrorDescription, Args extends (string | number | boolean)[]> = DbtyperError<
	ED["code"],
	JoinWithArgs<ED["msg"], Args>
>

export type DbtyperError<Code extends number, Message extends string> = {
	__sql_parser_error_code__: Code
	__sql_parser_error__: Message
}

export type DbtyperErrorShape = {
	__sql_parser_error_code__: number
	__sql_parser_error__: string
}

/**
 * EREG-5: where an error is in the SQL text, carried as suffixes of it, never as a counted offset (counting would cost
 * every token of every valid query, P-12): `at`, the text after the first token of the marked span (`null`: the end
 * of the text); `after`, the text after the span, or `{ next }`: the span ends before the token that has the text
 * `next` after it (#384: a name read up to the stream after it), or `{ tokens }`: the span is that many tokens (a
 * name a node of the parsed statement keeps, `a.b.c` five). src/core/error-place-text.ts turns it into ERR-13's place.
 */
export type ErrorPlace<At extends string | null = string | null, After extends string | SpanEnd = string | SpanEnd> = {
	__sql_error_place__: { at: At; after: After }
}

/** #384: how a marked span ends when its end is not given as the text after it ({@link ErrorPlace}). */
type SpanEnd = { next: string } | { tokens: number }

/**
 * EREG-5, ERR-17: the place of a lexer error: `from`, the text from the start of the broken construct; `after`, the
 * text after its opening (the quote, the tag), the marked span. The lexer has the text at the construct in hand but
 * read no token there, so this place cannot be the text after a token as in {@link ErrorPlace}.
 */
export type ErrorPlaceFrom<From extends string = string, After extends string = string> = {
	__sql_error_place__: { from: From; after: After }
}

/**
 * EREG-5: where a token is (`PeekToken<M, "place">`, src/lexer/parser-monad.ts): `after`, the text after it; `kind`,
 * whether it is the end of the text or a `;`.
 */
export type TokenPlace<After extends string = string, Kind extends "token" | "end" | ";" = "token" | "end" | ";"> = {
	after: After
	kind: Kind
}

/**
 * EREG-5, ERR-16, ERR-19: a statement of the SQL text: `at`, the text after its first word; `next`, the place of the
 * token after the statement (the next statement's first word, a `;` the statement stopped before, or the end);
 * `index`, the statements before it, empty ones not counted (ERR-16), as a `Count` of src/core/text-measure.ts
 * (decimal digits, lowest first; `""` for the first).
 */
export type StatementPlace<
	At extends string = string,
	Next extends TokenPlace = TokenPlace,
	Index extends string = string,
> = { at: At; next: Next; index: Index }

/**
 * #384: error `New`, written again from error `E` (a clause named, a message reworded), with the place `E` carries.
 * Built on the error path only.
 */
export type WithPlaceOf<E, New> = E extends { __sql_error_suggestion__: string }
	? PlaceOf<E, New> & Pick<E, "__sql_error_suggestion__">
	: PlaceOf<E, New>

/** {@link WithPlaceOf} without the suggestion. */
type PlaceOf<E, New> = E extends { __sql_error_place__: infer Place } ? New & { __sql_error_place__: Place } : New

/**
 * ERR-24: an error that carries a suggestion (`__sql_error_suggestion__`, set where the name is looked up on the error
 * path: src/parser/name-suggest.ts) as the did-you-mean error of its code: the registry entry the entry of its code
 * names in `didYouMean`, whose message is this one's two arguments and then the suggestion. Any other error is
 * unchanged. Error path only (src/core/error-statement.ts).
 */
export type WithSuggestion<E> = E extends {
	__sql_error_suggestion__: infer S extends string
	__sql_parser_error_code__: infer C
	__sql_parser_error__: infer M extends string
}
	? Extract<ErrorEntry, { code: C; didYouMean: string }> extends {
			msg: readonly [infer M0 extends string, infer M1 extends string, ...string[]]
			didYouMean: infer K extends ErrorIds
		}
		? M extends `${M0}${infer A}${M1}${infer B}`
			? PlaceOf<E, FormatErrorOf<Errors[K], [A, B, S]>>
			: E
		: E
	: E

type ErrorEntry = (typeof errors)[ErrorIds]

/**
 * ERR-23: the codes of the errors that may be read again for the word that caused them (src/parser/unexpected-word.ts):
 * those whose entry names `UNEXPECTED_TOKEN` in `didYouMean`. Not generic: worked out once per program.
 */
export type UnexpectedWordCodes = Extract<ErrorEntry, { didYouMean: "UNEXPECTED_TOKEN" }>["code"]

/** The codes of the errors whose entry has `placedBy: "name"`. Not generic: worked out once per program. */
export type NamePlacedCodes = Extract<ErrorEntry, { placedBy: "name" }>["code"]

/** ERR-19, ERR-Q20: the codes of the errors that have no place in the SQL text (`placedBy: "none"`): 3506. */
export type NoPlaceCodes = Extract<ErrorEntry, { placedBy: "none" }>["code"]

/** ERR-19: the codes of the errors placed at their operand where it is known, else with no place (`placedBy: "operand"`): 2501. */
export type OperandPlacedCodes = Extract<ErrorEntry, { placedBy: "operand" }>["code"]

/** The codes of the errors whose entry has `placedBy: "stop"`. Not generic: worked out once per program. */
export type StopPlacedCodes = Extract<ErrorEntry, { placedBy: "stop" }>["code"]

/** ERR-20: the fragments of the message of the entry of code `Code` (the names go between them). */
export type MessageFragments<Code> = Extract<ErrorEntry, { code: Code }>["msg"]

/** `E` as code and message only, without its place (ERR-19: an error with no place in the SQL text). */
export type WithoutPlace<E> = E extends DbtyperError<infer Code, infer Msg> ? DbtyperError<Code, Msg> : E

type ErrorDescription = {
	code: number
	msg: [string, ...string[]]
	/**
	 * ERR-24: the entry of the same error with a suggestion ("; did you mean …?"), which an error of this code becomes
	 * when its lookup found a name one edit away ({@link WithSuggestion}). ERR-23: `UNEXPECTED_TOKEN` on an error the
	 * parser reports at the token it stopped at, which becomes 1007 naming the misspelled word before it or at it
	 * ({@link UnexpectedWordCodes}).
	 */
	didYouMean?: string
	/**
	 * ERR-13, ERR-Q10 A (#384): `"name"` on an error found after parsing that names a token of the SQL, which a node of
	 * the parsed statement places (a name, a parameter): the statement is read again for its place
	 * ({@link NamePlacedCodes}). Errors about an expression (25xx-5xxx) are read again by their code range instead
	 * (`ExpressionPlaced`, src/parser/expression-place.ts). `"stop"` (#393, ERR-14) on a syntax error outside 1000-1899
	 * (a construct's "Expected …"): placed at the token the parser stopped at, as a 1xxx error is
	 * ({@link StopPlacedCodes}, `SyntaxErrorAt` in src/parser/skip-statement.ts).
	 * `"none"` (ERR-19, ERR-Q20 A): an error with no place in the SQL text ({@link NoPlaceCodes}: 3506).
	 * `"operand"` (ERR-19): placed at the operand an expression read finds, else no place, never the statement's first word ({@link OperandPlacedCodes}: 2501).
	 */
	placedBy?: "name" | "stop" | "none" | "operand"
}

/**
 * Error Code Registry
 *
 * This registry maps error codes to error messages with unique identifiers.
 *
 * Error Code Ranges (4-digit scheme with 100-code intervals):
 * - 1000-1099: Lexer/Tokenization Errors
 * - 1100-1199: Parser/SELECT Statement Errors
 * - 1200-1299: Parser/INSERT Statement Errors
 * - 1300-1399: Parser/UPDATE Statement Errors
 * - 1400-1499: Parser/DELETE Statement Errors
 * - 1500-1599: Parser/CREATE TABLE Errors
 * - 1600-1699: Parser/ALTER TABLE Errors
 * - 1700-1799: Parser/DROP TABLE Errors
 * - 1800-1899: Parser/CREATE/ALTER/DROP TYPE Errors
 * - 1900-1999: Other-dialect syntax (PostgreSQL-only in SQLite, SQLite-only in PostgreSQL), the SQLite DDL rules
 *   (1910-1918), TOO_MANY_STATEMENTS (1919) and unknown statements (1930, 1931)
 * - 2000-2099: Validation/Expression Errors
 * - 2100-2199: Validation/Statement Errors
 * - 2200-2299: Resolution/Table-Schema Errors
 * - 2300-2399: Resolution/Column Errors
 * - 2400-2499: Resolution/Other Errors
 * - 2500-2599: Type/Compatibility Errors
 * - 2600-2699: Type/Boolean Errors
 * - 2700-2799: Type/NULL Handling Errors
 * - 2800-2899: Type/Text Operations Errors
 * - 2900-2999: Type/Numeric Operations Errors
 * - 3000-3099: Type/Array Operations Errors
 * - 3100-3199: Type/Subquery Errors
 * - 3200-3299: Semantic/Duplicate-Existence Errors
 * - 3300-3399: Semantic/Constraint Errors
 * - 3400-3499: Semantic/SELECT Errors
 * - 3500-3599: Semantic/Statement Errors
 * - 3600-3699: Semantic/Function Errors
 * - 3700-3799: DDL/CREATE SCHEMA Errors
 * - 3800-3899: DDL/DROP SCHEMA Errors
 * - 3900-3999: DDL/CREATE VIEW Errors
 * - 4000-4099: DDL/ALTER TYPE Errors
 * - 4100-4199: DDL/Misc Errors
 * - 4200-4299: DML/JOIN Errors
 * - 4300-4399: DML/CASE Errors
 * - 4400-4499: DML/BETWEEN-IN Errors
 * - 4500-4599: DML/CAST Errors
 * - 4600-4699: DML/Window Function Errors
 * - 4700-4799: DML/Array Errors
 * - 4800-4899: DML/Operator Errors
 * - 4900-4999: DML/EXISTS Errors
 * - 5000-5099: DML/Misc Expression Errors
 * - 5100-5199: Type-Data/VARCHAR-NUMERIC Errors
 * - 5200-5299: Type-Data/DEFAULT Value Errors
 * - 5300-5399: Type-Data/FETCH-LIMIT Errors
 * - 5400-5499: Type-Data/Misc Errors
 * - 5500-5599: Compile-time limits
 * - 6000-6099: Migration/Untyped step Errors
 * - 6100-6199: Runtime/Database object Errors
 *
 * Guidelines for adding new error codes:
 * 1. Choose appropriate code range based on error category
 * 2. Create unique SCREAMING_SNAKE_CASE identifier
 * 3. Use array format for messages with interpolation: ["part1", "part2"]
 * 4. Use single-element array for static messages: ["message"]
 * 5. Ensure no duplicate IDs (compile-time check will catch this)
 * 6. Ensure no duplicate messages (compile-time check will catch this)
 * 7. Never reuse error code. If you delete error, mark that as OBSOLETE_<CODE>. The codes are used in online project help.
 */
const errors = {
	// Lexer/Tokenization Errors
	UNCLOSED_QUOTED_IDENTIFIER: {
		code: 1001,
		msg: ["Unclosed quoted identifier literal"],
	},
	UNCLOSED_STRING_LITERAL: {
		code: 1002,
		msg: ["Unclosed string literal"],
	},
	UNCLOSED_TAGGED_STRING: {
		code: 1003,
		msg: ["Unclosed tagged string"],
	},
	WRONG_STRING_TAG: {
		code: 1004,
		msg: ["Wrong string tag"],
	},
	UNBALANCED_PARENTHESES: {
		code: 1005,
		msg: ["Unbalanced parentheses"],
	},
	TOKEN_NOT_FOUND: {
		code: 1006,
		msg: [
			"Statement is not closed: an expected closing token was not found (for example a trigger with BEGIN but no END, or a missing `)`)",
		],
	},
	UNEXPECTED_TOKEN: {
		code: 1007,
		msg: ["Unexpected token at: ", ""],
	},
	CLOSING_BRACKET_NOT_FOUND: {
		code: 1008,
		msg: ["Closing bracket not found: ", ""],
	},
	UNMATCHED_CLOSING_BRACKET: {
		code: 1009,
		msg: ["Unmatched closing bracket: ", ""],
	},
	INVALID_INDEXED_PARAM: {
		code: 1010,
		msg: ["Invalid indexed parameter: ", ""],
	},
	UNCLOSED_BLOCK_COMMENT: {
		code: 1011,
		msg: ["Unclosed block comment: `/*` has no matching `*/`"],
	},

	// Other-dialect syntax (DSEL-5, DSEL-6, DSEL-7; rows of src/core/dialect.ts). Args: construct, this chain's dialect, hint.
	POSTGRES_ONLY_SYNTAX: {
		code: 1900,
		msg: ["", " is PostgreSQL-only; this database is ", "", ""],
	},
	SQLITE_ONLY_SYNTAX: {
		code: 1901,
		msg: ["", " is SQLite-only; this database is ", "", ""],
	},

	// SQLite types and keys (SQLT-11, SQLT-16, SQLT-18; #67)
	STRICT_TABLE_TYPE_NOT_ALLOWED: {
		code: 1910,
		msg: ["STRICT tables allow only INT, INTEGER, REAL, TEXT, BLOB, ANY"],
	},
	AUTOINCREMENT_NEEDS_INTEGER_PRIMARY_KEY: {
		code: 1911,
		msg: ["AUTOINCREMENT is allowed only on a column declared INTEGER PRIMARY KEY"],
	},
	EXPECTED_TABLE_OPTION_IN_CREATE_TABLE: {
		code: 1912,
		msg: ["Expected STRICT or WITHOUT ROWID"],
	},

	// SQLite DDL and names (SQLT-18, SQLT-21, SQLT-24, SQLT-26; #70)
	WITHOUT_ROWID_NEEDS_PRIMARY_KEY: {
		code: 1913,
		msg: ["WITHOUT ROWID tables need a PRIMARY KEY"],
	},
	SQLITE_ADD_COLUMN_RESTRICTED: {
		code: 1914,
		msg: ["SQLite cannot ADD COLUMN with ", ""],
	},
	SQLITE_NO_SCHEMAS: {
		code: 1915,
		msg: ["SQLite has no schemas; drop the schema qualifier, or use main or temp"],
	},
	REGEXP_NEEDS_FUNCTION: {
		code: 1917,
		msg: ["REGEXP needs a user function regexp(pattern, text); register one or use LIKE or GLOB"],
	},
	TOO_MANY_STATEMENTS: {
		code: 1919,
		msg: ["A script may have at most ", " statements; split it into several migrations"],
	},
	EXPECTED_CONFLICT_ACTION_AFTER_OR: {
		code: 1918,
		msg: ["Expected ABORT, FAIL, IGNORE, REPLACE or ROLLBACK after OR"],
	},
	UNKNOWN_CONFLICT_ACTION: {
		code: 1920,
		msg: ["Expected ROLLBACK, ABORT, FAIL, IGNORE or REPLACE after ON CONFLICT"],
	},
	SQLITE_UNSUPPORTED_STATEMENT: {
		code: 1916,
		msg: ["", " is not supported in migrations"],
	},
	FTS5_BAD_COLUMN: {
		code: 1921,
		msg: [
			"FTS5 column ",
			": a column is a bare name, optionally followed by UNINDEXED, and may not be rank or rowid",
		],
	},
	FTS5_UNKNOWN_OPTION: {
		code: 1922,
		msg: ["Unknown FTS5 option ", ""],
	},
	FTS5_MATCH_NEEDS_FTS5_TABLE: {
		code: 1923,
		msg: ["MATCH needs an FTS5 table or one of its columns on the left, in WHERE or ON"],
	},
	FTS5_AUX_NEEDS_FTS5_TABLE: {
		code: 1924,
		msg: ["", " needs an FTS5 table of the FROM clause as its first argument"],
	},
	FTS5_AUX_ARGUMENT_COUNT: {
		code: 1925,
		msg: ["", " takes ", " arguments"],
	},
	FTS5_TABLE_COLUMN_MISUSE: {
		code: 1926,
		msg: [
			"FTS5 table-name column ",
			" is only allowed with MATCH, as the first argument of bm25, highlight or snippet, or in an INSERT column list",
		],
	},

	// Unknown leading word of a statement (STMT-19)
	UNKNOWN_STATEMENT: {
		code: 1930,
		msg: [
			"Unknown statement keyword ",
			". If this is SQL dbtyper does not know, run it with queryUntyped or streamUntyped",
		],
	},
	UNKNOWN_STATEMENT_DID_YOU_MEAN: {
		code: 1931,
		msg: [
			"Unknown statement keyword ",
			"; did you mean ",
			"? If this is SQL dbtyper does not know, run it with queryUntyped or streamUntyped",
		],
	},
	// Unknown second word of CREATE / ALTER / DROP, untracked schema changes (#157, #158, STMT-Q2)
	UNKNOWN_STATEMENT_FORM: {
		code: 1936,
		msg: [
			"Unknown statement ",
			" ",
			". If this is SQL dbtyper does not know, run it with queryUntyped or streamUntyped",
		],
	},
	// SQLT-72: `json_each` / `json_tree` with no argument or more than two (#198)
	JSON_TABLE_FUNCTION_TAKES_1_OR_2_ARGUMENTS: {
		code: 1937,
		msg: ["", " takes 1 or 2 arguments: json [, path]"],
	},
	// PGT-43: a DO block (not of the PGT-42 shape) with schema DDL; applyUntyped / declare come with #32
	DO_BLOCK_CHANGES_SCHEMA: {
		code: 1938,
		msg: [
			"DO block changes the schema (",
			"); dbtyper cannot follow it. Run it with applyUntyped(sql, { effect }) and state its effect, or state the schema with declare(effect)",
		],
	},
	UNKNOWN_STATEMENT_FORM_DID_YOU_MEAN: {
		code: 1933,
		msg: [
			"Unknown statement ",
			" ",
			"; did you mean ",
			" ",
			"? If this is SQL dbtyper does not know, run it with queryUntyped or streamUntyped",
		],
	},
	EXPECTED_STATEMENT_FORM: {
		code: 1934,
		msg: ["Expected what to ", " (TABLE, VIEW, INDEX, …)"],
	},
	UNTRACKED_SCHEMA_CHANGE: {
		code: 1935,
		msg: ["", " is not supported: dbtyper cannot follow the schema change it makes. ", ""],
	},

	MULTIPLE_STATEMENTS_IN_QUERY: {
		code: 1932,
		msg: [
			"This driver takes one statement per query or stream call (a text with several statements fails or runs only its first); send each statement separately",
		],
	},

	// Parser Syntax Errors - Expected Keywords/Tokens
	// SELECT Statement
	EXPECTED_SELECT_AFTER_WITH: {
		code: 1100,
		msg: ["Expected SELECT, INSERT, UPDATE or DELETE after WITH clause"],
	},
	EXPECTED_SELECT_IN_SUBQUERY: {
		code: 1101,
		msg: ["Expected SELECT in subquery"],
	},
	EXPECTED_SELECT_IN_DERIVED_TABLE: {
		code: 1102,
		msg: ["Expected SELECT in derived table"],
	},
	EXPECTED_SELECT_IN_EXISTS_SUBQUERY: {
		code: 1103,
		msg: ["Expected SELECT in EXISTS subquery"],
	},
	EXPECTED_SELECT_OR_WITH_AFTER_AS_IN_CREATE_VIEW: {
		code: 1104,
		msg: ["Expected SELECT or WITH after AS in CREATE VIEW"],
	},
	// Group 1: EXPECTED_SEMICOLON (consolidated from 14 codes)
	EXPECTED_SEMICOLON: {
		code: 1105,
		msg: ["Expected semicolon after ", ""],
		didYouMean: "UNEXPECTED_TOKEN",
	},
	EXPECTED_FROM_AFTER_SELECT_LIST: {
		code: 1106,
		msg: [
			"Expected FROM after SELECT list, or the list holds a form dbtyper does not support (for example substring(x from 'a'), an array slice a[1:2])",
		],
		didYouMean: "UNEXPECTED_TOKEN",
	},
	EXPECTED_BY_AFTER_GROUP: {
		code: 1107,
		msg: ["Expected BY after GROUP"],
	},
	EXPECTED_BY_AFTER_ORDER: {
		code: 1108,
		msg: ["Expected BY after ORDER"],
	},
	EXPECTED_BY_AFTER_ORDER_IN_OVER_CLAUSE: {
		code: 1109,
		msg: ["Expected BY after ORDER in OVER clause"],
	},
	EXPECTED_BY_AFTER_PARTITION: {
		code: 1110,
		msg: ["Expected BY after PARTITION"],
	},
	EXPECTED_CTE_NAME_IN_WITH: {
		code: 1111,
		msg: ["Expected CTE name in WITH"],
	},
	EXPECTED_ALIAS_AFTER_CTE: {
		code: 1112,
		msg: ["Expected alias after CTE"],
	},
	EXPECTED_ALIAS_AFTER_DERIVED_TABLE: {
		code: 1113,
		msg: ["Expected alias after derived table"],
	},
	EXPECTED_ALIAS_NAME_AFTER_AS: {
		code: 1114,
		msg: ["Expected alias name after AS"],
	},
	EXPECTED_ALIAS_OR_JOIN_CLAUSE_AFTER_TABLE: {
		code: 1115,
		msg: ["Expected alias or join clause after table"],
	},
	EXPECTED_OPEN_PAREN_AFTER_AS_IN_WITH: {
		code: 1116,
		msg: ["Expected open paren after AS in WITH"],
	},
	EXPECTED_END_AFTER_CASE: {
		code: 1117,
		msg: ["Expected END after CASE"],
	},
	EXPECTED_WHEN_AFTER_CASE_EXPRESSION: {
		code: 1118,
		msg: ["Expected WHEN after CASE expression"],
	},
	EXPECTED_WHEN_ELSE_OR_END_IN_CASE: {
		code: 1119,
		msg: ["Expected WHEN ELSE or END in CASE"],
	},
	// Group 2: EXPECTED_TABLE_NAME (consolidated from 14 codes)
	EXPECTED_TABLE_NAME: {
		code: 1120,
		msg: ["Expected table name ", ""],
	},
	EXPECTED_TABLE_NAME_OR_OPEN_PAREN_IN_FROM: {
		code: 1121,
		msg: ["Expected table name or `(` in FROM"],
	},
	// SQLT-73: `INDEXED BY` without a name
	EXPECTED_INDEX_NAME_AFTER_INDEXED_BY: {
		code: 1122,
		msg: ["Expected index name after INDEXED BY"],
	},
	// SEL-40: a VALUES CTE body
	EXPECTED_OPEN_PAREN_IN_VALUES: {
		code: 1123,
		msg: ["Expected `(` before a VALUES row"],
	},
	EXPECTED_COMMA_OR_CLOSE_PAREN_IN_VALUES_ROW: {
		code: 1124,
		msg: ["Expected `,` or `)` in a VALUES row"],
	},
	EXPECTED_FIRST_OR_LAST_AFTER_NULLS: {
		code: 1127,
		msg: ["Expected FIRST or LAST after NULLS"],
	},
	// PGT-37: PostgreSQL "the combining JOIN type must be INNER or LEFT for a LATERAL reference"
	LATERAL_JOIN_TYPE_MUST_BE_INNER_OR_LEFT: {
		code: 1125,
		msg: ["LATERAL join type must be INNER or LEFT, not ", ""],
	},
	// SEL-44: a malformed locking clause
	EXPECTED_LOCK_STRENGTH_AFTER_FOR: {
		code: 1126,
		msg: ["Expected ", " after ", ""],
	},

	// INSERT Statement
	EXPECTED_INTO_AFTER_INSERT: {
		code: 1200,
		msg: ["Expected INTO after INSERT"],
	},
	OBSOLETE_1201_EXPECTED_SEMICOLON_AFTER_INSERT: {
		code: 1201,
		msg: ["Use EXPECTED_SEMICOLON with context parameter"],
	},
	EXPECTED_OPEN_PAREN_AFTER_VALUES_IN_INSERT: {
		code: 1202,
		msg: ["Expected `(` after VALUES in INSERT"],
	},
	EXPECTED_CLOSE_PAREN_AFTER_INSERT_VALUES: {
		code: 1203,
		msg: ["Expected `)` after INSERT values"],
	},
	EXPECTED_OPEN_PAREN_AFTER_COMMA_BETWEEN_INSERT_VALUES_ROWS: {
		code: 1204,
		msg: ["Expected `(` after `,` between INSERT VALUES rows"],
	},
	EXPECTED_OPEN_PAREN_COLUMN_LIST_AFTER_TABLE_IN_INSERT: {
		code: 1205,
		msg: ["Expected `(` (column list) after table in INSERT"],
	},
	// Group 3: EXPECTED_COLUMN_NAME (consolidated from 8 codes)
	EXPECTED_COLUMN_NAME: {
		code: 1206,
		msg: ["Expected column name ", ""],
	},
	EXPECTED_COMMA_OR_CLOSE_PAREN_IN_INSERT_COLUMN_LIST: {
		code: 1207,
		msg: ["Expected `,` or `)` in INSERT column list"],
	},
	EXPECTED_COMMA_BETWEEN_INSERT_VALUES: {
		code: 1208,
		msg: ["Expected `,` between INSERT values"],
	},
	EXPECTED_VALUES_OR_SELECT_AFTER_COLUMN_LIST_IN_INSERT: {
		code: 1209,
		msg: ["Expected VALUES or SELECT after column list in INSERT"],
	},
	EXPECTED_VALUES_AFTER_DEFAULT_IN_INSERT: {
		code: 1226,
		msg: ["Expected VALUES after DEFAULT in INSERT"],
	},
	RESERVED_WORD_AS_NAME: {
		code: 1227,
		msg: ["`", "` is a reserved word in ", '; quote it to use it as a name: "', '"'],
	},
	EXPECTED_CONFLICT_AFTER_ON_IN_INSERT: {
		code: 1210,
		msg: ["Expected CONFLICT after ON in INSERT"],
	},
	EXPECTED_OPEN_PAREN_AFTER_ON_CONFLICT_IN_INSERT: {
		code: 1211,
		msg: ["Expected `(` after ON CONFLICT in INSERT"],
	},
	OBSOLETE_1212_EXPECTED_COLUMN_NAME_IN_ON_CONFLICT: {
		code: 1212,
		msg: ["Use EXPECTED_COLUMN_NAME with context parameter"],
	},
	EXPECTED_COMMA_OR_CLOSE_PAREN_IN_ON_CONFLICT_COLUMN_LIST: {
		code: 1213,
		msg: ["Expected `,` or `)` in ON CONFLICT column list"],
	},
	EXPECTED_DO_AFTER_ON_CONFLICT_COLUMN_LIST_IN_INSERT: {
		code: 1214,
		msg: ["Expected DO after ON CONFLICT column list in INSERT"],
	},
	EXPECTED_DO_AFTER_ON_CONFLICT_COLUMNS_IN_INSERT: {
		code: 1215,
		msg: ["Expected DO after ON CONFLICT columns in INSERT"],
	},
	EXPECTED_UPDATE_AFTER_DO_IN_INSERT_ON_CONFLICT: {
		code: 1216,
		msg: ["Expected UPDATE or NOTHING after DO in INSERT ON CONFLICT"],
	},
	EXPECTED_SET_AFTER_UPDATE_IN_INSERT_ON_CONFLICT: {
		code: 1217,
		msg: ["Expected SET after UPDATE in INSERT ON CONFLICT"],
	},
	OBSOLETE_1218_EXPECTED_COLUMN_NAME_IN_ON_CONFLICT_UPDATE: {
		code: 1218,
		msg: ["Use EXPECTED_COLUMN_NAME with context parameter"],
	},
	EXPECTED_EQUALS_AFTER_COLUMN_IN_ON_CONFLICT_UPDATE: {
		code: 1219,
		msg: ["Expected `=` after column in ON CONFLICT UPDATE"],
	},
	OBSOLETE_1220_EXPECTED_TABLE_NAME_IN_INSERT_INTO: {
		code: 1220,
		msg: ["Use EXPECTED_TABLE_NAME with context parameter"],
	},
	OBSOLETE_1221_EXPECTED_TABLE_NAME_AFTER_DOT_IN_INSERT_INTO: {
		code: 1221,
		msg: ["Use EXPECTED_TABLE_NAME with context parameter"],
	},
	OBSOLETE_1222_EXPECTED_COMMA_WHERE_OR_END_AFTER_ON_CONFLICT_SET: {
		code: 1222,
		msg: ["Expected `,`, WHERE, or end after ON CONFLICT SET"],
	},
	OBSOLETE_1223_INVALID_VALUE_EXPRESSION_IN_INSERT: {
		code: 1223,
		msg: ["Invalid value expression in INSERT"],
	},
	OBSOLETE_1224_INVALID_VALUE_EXPRESSION_IN_ON_CONFLICT_UPDATE: {
		code: 1224,
		msg: ["Invalid value expression in ON CONFLICT UPDATE"],
	},

	// UPDATE Statement
	OBSOLETE_1300_EXPECTED_SET_IN_UPDATE: {
		code: 1300,
		msg: [
			"Obsolete, no longer reported: Expected SET in UPDATE (EXPECTED_SET_AFTER_TABLE_IN_UPDATE is reported first)",
		],
	},
	EXPECTED_SET_AFTER_TABLE_IN_UPDATE: {
		code: 1301,
		msg: ["Expected SET after table in UPDATE"],
	},
	OBSOLETE_1302_EXPECTED_SEMICOLON_AFTER_UPDATE: {
		code: 1302,
		msg: ["Use EXPECTED_SEMICOLON with context parameter"],
	},
	OBSOLETE_1303_EXPECTED_COLUMN_NAME_IN_UPDATE_SET: {
		code: 1303,
		msg: ["Use EXPECTED_COLUMN_NAME with context parameter"],
	},
	EXPECTED_EQUALS_AFTER_COLUMN_IN_UPDATE_SET: {
		code: 1304,
		msg: ["Expected `=` after column in UPDATE SET"],
	},
	EXPECTED_COMMA_FROM_WHERE_OR_END_AFTER_UPDATE_ASSIGNMENT: {
		code: 1305,
		msg: ["Expected `,`, FROM, WHERE, or end after UPDATE assignment"],
		didYouMean: "UNEXPECTED_TOKEN",
	},
	OBSOLETE_1306_EXPECTED_TABLE_NAME_IN_UPDATE: {
		code: 1306,
		msg: ["Use EXPECTED_TABLE_NAME with context parameter"],
	},
	OBSOLETE_1307_EXPECTED_TABLE_NAME_IN_UPDATE_FROM: {
		code: 1307,
		msg: ["Use EXPECTED_TABLE_NAME with context parameter"],
	},
	OBSOLETE_1308_EXPECTED_TABLE_NAME_AFTER_DOT_IN_UPDATE: {
		code: 1308,
		msg: ["Use EXPECTED_TABLE_NAME with context parameter"],
	},

	// DELETE Statement
	EXPECTED_FROM_AFTER_DELETE: {
		code: 1400,
		msg: ["Expected FROM after DELETE"],
	},
	OBSOLETE_1401_EXPECTED_SEMICOLON_AFTER_DELETE: {
		code: 1401,
		msg: ["Use EXPECTED_SEMICOLON with context parameter"],
	},
	OBSOLETE_1402_EXPECTED_TABLE_NAME_IN_DELETE_FROM: {
		code: 1402,
		msg: ["Use EXPECTED_TABLE_NAME with context parameter"],
	},
	OBSOLETE_1403_EXPECTED_TABLE_NAME_IN_DELETE_USING: {
		code: 1403,
		msg: ["Use EXPECTED_TABLE_NAME with context parameter"],
	},
	OBSOLETE_1404_EXPECTED_TABLE_NAME_AFTER_DOT_IN_DELETE_FROM: {
		code: 1404,
		msg: ["Use EXPECTED_TABLE_NAME with context parameter"],
	},
	BARE_DML_ALIAS_NEEDS_AS: {
		code: 1309,
		msg: ["On SQLite the alias of the target table of ", " needs AS: write AS ", ""],
	},
	EXPECTED_ALIAS_OR_END_OF_TABLE_IN_DELETE_FROM: {
		code: 1405,
		msg: ["Expected alias or end of table in DELETE FROM"],
	},

	// CREATE TABLE
	OBSOLETE_1500_EXPECTED_SEMICOLON_AFTER_CREATE_TABLE: {
		code: 1500,
		msg: ["Use EXPECTED_SEMICOLON with context parameter"],
	},
	EXPECTED_OPEN_PAREN_BEFORE_COLUMN_LIST_IN_CREATE_TABLE: {
		code: 1501,
		msg: ["Expected `(` before column list in CREATE TABLE"],
	},
	EXPECTED_CLOSE_PAREN_BEFORE_END_OF_CREATE_TABLE: {
		code: 1502,
		msg: ["Expected `)` before end of CREATE TABLE"],
	},
	OBSOLETE_1503_EXPECTED_COLUMN_NAME_IN_CREATE_TABLE: {
		code: 1503,
		msg: ["Use EXPECTED_COLUMN_NAME with context parameter"],
	},
	EXPECTED_COLUMN_TYPE_IN_CREATE_TABLE: {
		code: 1504,
		msg: ["Expected column type in CREATE TABLE"],
	},
	EXPECTED_COMMA_OR_CLOSE_PAREN_AFTER_COLUMN_DEFINITION: {
		code: 1505,
		msg: ["Expected `,` or `)` after column definition"],
	},
	OBSOLETE_1506_EXPECTED_TABLE_NAME_IN_CREATE_TABLE: {
		code: 1506,
		msg: ["Use EXPECTED_TABLE_NAME with context parameter"],
	},
	EXPECTED_NOT_AFTER_IF_IN_CREATE_TABLE: {
		code: 1507,
		msg: ["Expected `not` after `IF` in CREATE TABLE"],
	},
	EXPECTED_EXISTS_AFTER_IF_NOT_IN_CREATE_TABLE: {
		code: 1508,
		msg: ["Expected `exists` after `IF NOT` in CREATE TABLE"],
	},
	EXPECTED_DEFAULT_VALUE: {
		code: 1509,
		msg: ["Expected DEFAULT value"],
	},
	EXPECTED_NULL_AFTER_NOT: {
		code: 1510,
		msg: ["Expected NULL after NOT"],
	},
	EXPECTED_SELECT_OR_WITH_AFTER_AS_IN_CREATE_TABLE: {
		code: 1511,
		msg: ["Expected SELECT or WITH after AS in CREATE TABLE"],
	},
	EXPECTED_KEY_AFTER_PRIMARY_OR_FOREIGN_IN_CREATE_TABLE: {
		code: 1512,
		msg: ["Expected KEY after PRIMARY or FOREIGN in CREATE TABLE"],
	},
	EXPECTED_OPEN_PAREN_IN_CREATE_TABLE_CONSTRAINT: {
		code: 1513,
		msg: ["Expected `(` in CREATE TABLE constraint"],
	},
	EXPECTED_CONSTRAINT_AFTER_NAME_IN_CREATE_TABLE: {
		code: 1514,
		msg: ["Expected a constraint after the constraint name in CREATE TABLE"],
	},
	EXPECTED_CONSTRAINT_NAME_IN_CREATE_TABLE: {
		code: 1515,
		msg: ["Expected constraint name after CONSTRAINT in CREATE TABLE"],
	},
	EXPECTED_REFERENCES_AFTER_FOREIGN_KEY: {
		code: 1516,
		msg: ["Expected REFERENCES after FOREIGN KEY (columns) in CREATE TABLE"],
	},
	EXPECTED_ALWAYS_AFTER_GENERATED: {
		code: 1517,
		msg: ["Expected ALWAYS after GENERATED in CREATE TABLE"],
	},
	EXPECTED_AS_AFTER_GENERATED_ALWAYS: {
		code: 1518,
		msg: ["Expected AS after GENERATED ALWAYS in CREATE TABLE"],
	},
	MULTIPLE_PRIMARY_KEYS: {
		code: 1519,
		msg: ["Multiple primary keys for table ", " are not allowed"],
	},
	EXPECTED_COLUMN_AFTER_COMMA_IN_CREATE_TABLE: {
		code: 1520,
		msg: ["Expected a column or a table constraint after `,` in CREATE TABLE"],
	},

	// ALTER TABLE
	OBSOLETE_1600_EXPECTED_SEMICOLON_AFTER_ALTER_TABLE: {
		code: 1600,
		msg: ["Use EXPECTED_SEMICOLON with context parameter"],
	},
	EXPECTED_TABLE_AFTER_ALTER: {
		code: 1601,
		msg: ["Expected TABLE after ALTER"],
	},
	OBSOLETE_1602_EXPECTED_TABLE_NAME_IN_ALTER_TABLE: {
		code: 1602,
		msg: ["Use EXPECTED_TABLE_NAME with context parameter"],
	},
	OBSOLETE_1603_EXPECTED_TABLE_NAME_AFTER_DOT_IN_ALTER_TABLE: {
		code: 1603,
		msg: ["Use EXPECTED_TABLE_NAME with context parameter"],
	},
	OBSOLETE_1604_EXPECTED_COLUMN_NAME_AFTER_ADD_IN_ALTER_TABLE: {
		code: 1604,
		msg: ["Use EXPECTED_COLUMN_NAME with context parameter"],
	},
	OBSOLETE_1605_EXPECTED_COLUMN_NAME_AFTER_ALTER_COLUMN: {
		code: 1605,
		msg: ["Use EXPECTED_COLUMN_NAME with context parameter"],
	},
	OBSOLETE_1606_EXPECTED_COLUMN_NAME_AFTER_DROP_COLUMN: {
		code: 1606,
		msg: ["Use EXPECTED_COLUMN_NAME with context parameter"],
	},
	EXPECTED_COLUMN_TYPE_IN_ALTER_TABLE: {
		code: 1607,
		msg: ["Expected column type in ALTER TABLE"],
	},
	EXPECTED_TYPE_SET_OR_DROP_AFTER_ALTER_COLUMN: {
		code: 1608,
		msg: ["Expected TYPE, SET, or DROP after ALTER COLUMN"],
	},
	EXPECTED_NULL_AFTER_SET_NOT: {
		code: 1609,
		msg: ["Expected NULL after SET NOT"],
	},
	EXPECTED_EXISTS_AFTER_IF_IN_ALTER_TABLE: {
		code: 1610,
		msg: ["Expected `exists` after `IF` in ALTER TABLE"],
	},
	EXPECTED_ALTER_TABLE_ACTION: {
		code: 1611,
		msg: ["Expected an action (ADD, DROP, RENAME, ALTER, …) in ALTER TABLE"],
	},
	EXPECTED_NOT_EXISTS_AFTER_IF_ON_COLUMN: {
		code: 1612,
		msg: ["Expected ", " after `IF` on a column in ALTER TABLE"],
	},

	// DROP TABLE
	OBSOLETE_1700_EXPECTED_SEMICOLON_AFTER_DROP_TABLE: {
		code: 1700,
		msg: ["Use EXPECTED_SEMICOLON with context parameter"],
	},
	OBSOLETE_1701_EXPECTED_TABLE_NAME_IN_DROP_TABLE: {
		code: 1701,
		msg: ["Use EXPECTED_TABLE_NAME with context parameter"],
	},
	EXPECTED_EXISTS_AFTER_IF_IN_DROP_TABLE: {
		code: 1702,
		msg: ["Expected `exists` after `IF` in DROP TABLE"],
	},
	EXPECTED_DOT_OR_END_OF_TABLE_NAME_IN_DROP_TABLE: {
		code: 1703,
		msg: ["Expected `.` or end of table name in DROP TABLE"],
	},
	OBSOLETE_1704_EXPECTED_SEMICOLON_AFTER_QUALIFIED_TABLE_NAME_IN_DROP_TABLE: {
		code: 1704,
		msg: ["Use EXPECTED_SEMICOLON with context parameter"],
	},

	EXPECTED_EXISTS_AFTER_IF_IN_DROP_VIEW: {
		code: 1705,
		msg: ["Expected `exists` after `IF` in DROP VIEW"],
	},
	EXPECTED_VIEW_NAME_IN_DROP_VIEW: {
		code: 1706,
		msg: ["Expected view name in DROP VIEW"],
	},

	// CREATE/ALTER/DROP TYPE
	OBSOLETE_1800_EXPECTED_SEMICOLON_AFTER_CREATE_TYPE: {
		code: 1800,
		msg: ["Use EXPECTED_SEMICOLON with context parameter"],
	},
	OBSOLETE_1801_EXPECTED_SEMICOLON_AFTER_ALTER_TYPE: {
		code: 1801,
		msg: ["Use EXPECTED_SEMICOLON with context parameter"],
	},
	OBSOLETE_1802_EXPECTED_SEMICOLON_AFTER_DROP_TYPE: {
		code: 1802,
		msg: ["Use EXPECTED_SEMICOLON with context parameter"],
	},
	EXPECTED_AS_AFTER_TYPE_NAME_IN_CREATE_TYPE: {
		code: 1803,
		msg: ["Expected `as` after type name in CREATE TYPE"],
	},
	EXPECTED_ENUM_AFTER_AS_IN_CREATE_TYPE: {
		code: 1804,
		msg: ["Expected `enum` after `AS` in CREATE TYPE"],
	},
	EXPECTED_OPEN_PAREN_BEFORE_ENUM_VALUES_IN_CREATE_TYPE: {
		code: 1805,
		msg: ["Expected `(` before enum values in CREATE TYPE"],
	},
	EXPECTED_STRING_LITERAL_FOR_ENUM_VALUE_IN_CREATE_TYPE: {
		code: 1806,
		msg: ["Expected string literal for enum value in CREATE TYPE"],
	},
	EXPECTED_STRING_LITERAL_FOR_ENUM_VALUE_IN_ALTER_TYPE: {
		code: 1807,
		msg: ["Expected string literal for enum value in ALTER TYPE"],
	},
	EXPECTED_COMMA_OR_CLOSE_PAREN_AFTER_ENUM_VALUE_IN_CREATE_TYPE: {
		code: 1808,
		msg: ["Expected `,` or `)` after enum value in CREATE TYPE"],
	},
	OBSOLETE_1809_EXPECTED_TYPE_NAME_IN_ALTER_TYPE: {
		code: 1809,
		msg: ["Use EXPECTED_TYPE_NAME with context parameter"],
	},
	OBSOLETE_1810_EXPECTED_TYPE_NAME_IN_DROP_TYPE: {
		code: 1810,
		msg: ["Use EXPECTED_TYPE_NAME with context parameter"],
	},
	OBSOLETE_1811_EXPECTED_TYPE_NAME_AFTER_DOT_IN_ALTER_TYPE: {
		code: 1811,
		msg: ["Use EXPECTED_TYPE_NAME with context parameter"],
	},
	OBSOLETE_1812_EXPECTED_TYPE_NAME_AFTER_DOT_IN_DROP_TYPE: {
		code: 1812,
		msg: ["Use EXPECTED_TYPE_NAME with context parameter"],
	},
	EXPECTED_ADD_IN_ALTER_TYPE: {
		code: 1813,
		msg: ["Expected `add` in ALTER TYPE"],
	},
	EXPECTED_VALUE_AFTER_ADD_IN_ALTER_TYPE: {
		code: 1814,
		msg: ["Expected `value` after `ADD` in ALTER TYPE"],
	},
	EXPECTED_NOT_AFTER_IF_IN_CREATE_TYPE: {
		code: 1815,
		msg: ["Expected `not` after `IF` in CREATE TYPE"],
	},
	EXPECTED_EXISTS_AFTER_IF_NOT_IN_CREATE_TYPE: {
		code: 1816,
		msg: ["Expected `exists` after `IF NOT` in CREATE TYPE"],
	},
	EXPECTED_EXISTS_AFTER_IF_IN_DROP_TYPE: {
		code: 1817,
		msg: ["Expected `exists` after `IF` in DROP TYPE"],
	},
	EXPECTED_VALUE_OR_TO_AFTER_RENAME_IN_ALTER_TYPE: {
		code: 1818,
		msg: ["Expected `VALUE` or `TO` after `RENAME` in ALTER TYPE"],
	},

	// Statement Validation
	INVALID_ALTER_TABLE_NAME: {
		code: 2107,
		msg: ["Invalid ALTER TABLE name (internal parser error; please report this SQL as a dbtyper issue)"],
	},
	INVALID_CREATE_TABLE_NAME_PARSE: {
		code: 2108,
		msg: ["Invalid CREATE TABLE name (internal parser error; please report this SQL as a dbtyper issue)"],
	},
	INVALID_DROP_TABLE_PARSE: {
		code: 2109,
		msg: ["Invalid DROP TABLE statement (internal parser error; please report this SQL as a dbtyper issue)"],
	},
	INVALID_CREATE_TYPE_NAME_PARSE: {
		code: 2110,
		msg: ["Invalid CREATE TYPE name (internal parser error; please report this SQL as a dbtyper issue)"],
	},
	INVALID_ALTER_TYPE_PARSE: {
		code: 2111,
		msg: ["Invalid ALTER TYPE statement (internal parser error; please report this SQL as a dbtyper issue)"],
	},
	// RUN-51: SQL typed as a plain `string` cannot be parsed by the type checker
	SQL_NOT_STRING_LITERAL: {
		code: 2120,
		msg: [
			"SQL must be a string literal to be type-checked; for SQL built at run time use queryUntyped or streamUntyped",
		],
	},
	INVALID_DROP_TYPE_PARSE: {
		code: 2112,
		msg: ["Invalid DROP TYPE statement (internal parser error; please report this SQL as a dbtyper issue)"],
	},
	INVALID_NUMBER: {
		code: 2116,
		msg: ["Invalid number"],
	},
	INVALID_NUMBER_FOR_VARCHAR_LENGTH: {
		code: 2117,
		msg: ["Invalid number for VARCHAR length"],
	},
	INVALID_PRECISION_NUMBER: {
		code: 2118,
		msg: ["Invalid precision number"],
	},
	INVALID_SCALE_NUMBER: {
		code: 2119,
		msg: ["Invalid scale number"],
	},

	// Resolution Errors - Unknown X
	// Table/Schema Resolution
	// Group 1: UNKNOWN_TABLE_* consolidated (Phase 2)
	UNKNOWN_TABLE: {
		code: 2200,
		msg: ["Unknown table ", " in ", ""],
		placedBy: "name",
	},
	// PGT-25: `ON CONFLICT ON CONSTRAINT name` with a name the table does not have
	UNKNOWN_CONSTRAINT: {
		code: 2220,
		msg: ["Unknown constraint ", " on table ", ""],
	},
	// SQLT-73: `INDEXED BY name` with a name no CREATE INDEX of the table has (also after a CTE or a view)
	UNKNOWN_INDEX: {
		code: 2221,
		msg: ["Unknown index ", " on table ", ""],
	},
	// #311, SEL-9: an unknown table (`schema.table` of a known schema, or a table of the default schema) with a table name one edit away
	UNKNOWN_TABLE_DID_YOU_MEAN: {
		code: 2222,
		msg: ["Unknown table ", " in ", "; did you mean ", "?"],
	},
	// RUN-58: the PostgreSQL schema placeholder names something other than a schema
	SCHEMA_PLACEHOLDER_NAMES_ONLY_A_SCHEMA: {
		code: 2223,
		msg: ['"$schema" is the schema placeholder and may only name a schema'],
	},
	OBSOLETE_2201_UNKNOWN_TABLE_UPDATE: {
		code: 2201,
		msg: ["Use UNKNOWN_TABLE with context parameter"],
	},

	OBSOLETE_2203_UNKNOWN_TABLE_INSERT_INTO: {
		code: 2203,
		msg: ["Use UNKNOWN_TABLE with context parameter"],
	},
	OBSOLETE_2204_UNKNOWN_TABLE_DELETE_FROM: {
		code: 2204,
		msg: ["Use UNKNOWN_TABLE with context parameter"],
	},
	OBSOLETE_2205_UNKNOWN_TABLE_IN_DELETE_USING: {
		code: 2205,
		msg: ["Use UNKNOWN_TABLE with context parameter"],
	},

	// Group 2: UNKNOWN_SCHEMA_OR_TABLE_* consolidated (Phase 2)
	UNKNOWN_SCHEMA_OR_TABLE: {
		code: 2207,
		msg: ["Unknown schema or table ", " in ", ""],
	},
	OBSOLETE_2208_UNKNOWN_SCHEMA_OR_TABLE_IN_FROM: {
		code: 2208,
		msg: ["Use UNKNOWN_SCHEMA_OR_TABLE with context parameter"],
	},
	OBSOLETE_2209_UNKNOWN_SCHEMA_OR_TABLE_IN_UPDATE: {
		code: 2209,
		msg: ["Use UNKNOWN_SCHEMA_OR_TABLE with context parameter"],
	},

	OBSOLETE_2211_UNKNOWN_SCHEMA_OR_TABLE_IN_INSERT_INTO: {
		code: 2211,
		msg: ["Use UNKNOWN_SCHEMA_OR_TABLE with context parameter"],
	},
	OBSOLETE_2212_UNKNOWN_SCHEMA_OR_TABLE_IN_DELETE_FROM: {
		code: 2212,
		msg: ["Use UNKNOWN_SCHEMA_OR_TABLE with context parameter"],
	},
	OBSOLETE_2213_UNKNOWN_SCHEMA_OR_TABLE_IN_DELETE_USING: {
		code: 2213,
		msg: ["Use UNKNOWN_SCHEMA_OR_TABLE with context parameter"],
	},
	// Group 4: UNKNOWN_SCHEMA_FOR_* consolidated (Phase 2)
	UNKNOWN_SCHEMA: {
		code: 2214,
		msg: ["Unknown schema ", " for ", ""],
	},
	OBSOLETE_2215_UNKNOWN_SCHEMA_FOR_CREATE_TYPE: {
		code: 2215,
		msg: ["Use UNKNOWN_SCHEMA with context parameter"],
	},
	OBSOLETE_2216_UNKNOWN_SCHEMA_FOR_CREATE_VIEW: {
		code: 2216,
		msg: ["Use UNKNOWN_SCHEMA with context parameter"],
	},

	// Column Resolution
	// Group 3: UNKNOWN_COLUMN_* consolidated (Phase 2)
	UNKNOWN_COLUMN: {
		code: 2300,
		msg: ["Unknown column ", " in ", ""],
		didYouMean: "UNKNOWN_COLUMN_DID_YOU_MEAN",
		placedBy: "name",
	},
	// ERR-24: an unknown column with a column of the tables in scope one edit away
	UNKNOWN_COLUMN_DID_YOU_MEAN: {
		code: 2302,
		msg: ["Unknown column ", " in ", "; did you mean ", "?"],
	},
	OBSOLETE_2301_UNKNOWN_COLUMN_UPDATE_SET: {
		code: 2301,
		msg: ["Use UNKNOWN_COLUMN with context parameter"],
	},

	OBSOLETE_2303_UNKNOWN_COLUMN_IN_INSERT_COLUMN_LIST: {
		code: 2303,
		msg: ["Use UNKNOWN_COLUMN with context parameter"],
	},
	OBSOLETE_2304_UNKNOWN_COLUMN_IN_ON_CONFLICT: {
		code: 2304,
		msg: ["Use UNKNOWN_COLUMN with context parameter"],
	},
	OBSOLETE_2305_UNKNOWN_COLUMN_IN_ON_CONFLICT_DO_UPDATE_SET: {
		code: 2305,
		msg: ["Use UNKNOWN_COLUMN with context parameter"],
	},
	UNKNOWN_COLUMN_SCHEMA_TABLE_COLUMN: {
		code: 2306,
		msg: ["Unknown column ", ".", ".", ""],
		placedBy: "name",
	},
	UNKNOWN_QUALIFIED_COLUMN: {
		code: 2307,
		msg: ["Unknown qualified column ", ".", "", ""],
		placedBy: "name",
	},
	UNKNOWN_ALIAS_IN_SELECT_STAR: {
		code: 2308,
		msg: ["Unknown alias in SELECT ... *"],
		placedBy: "name",
	},

	// Other Resolution
	UNKNOWN_QUERY_PARAMETER: {
		code: 2400,
		msg: ["Unknown query parameter: ", ""],
		placedBy: "name",
	},
	"<deleted>2401": {
		code: 2401,
		msg: [""],
	},
	OBSOLETE_2402_UNKNOWN_WINDOW_FUNCTION: {
		code: 2402,
		msg: ["Use UNKNOWN_FUNCTION"],
	},
	POSITIONAL_PARAMETER_REQUIRES_ARRAY: {
		code: 2403,
		msg: ["Positional parameter (?) requires array of parameters, not named parameters"],
	},
	POSITIONAL_PARAMETER_OUT_OF_BOUNDS: {
		code: 2404,
		msg: ["Positional parameter index ", " is out of bounds"],
		placedBy: "name",
	},

	CANNOT_INFER_PARAMETER_TYPE: {
		code: 2405,
		msg: ["cannot infer the type of parameter ", "; use CAST(", " AS …)"],
		placedBy: "name",
	},
	// Internal (PARAM-14): never shown; the probe run of src/core/param-probe.ts reads a parameter that the SQL uses
	PARAMETER_PROBE_READ: {
		code: 2406,
		msg: ["internal: a parameter was read"],
	},
	TOO_MANY_PARAMETERS: {
		code: 2407,
		msg: [
			"A statement may have at most ",
			" positional parameters; pass fewer values or split it into several statements",
		],
	},
	// JSON-10: a `jsonTypes` key of `sqlMigrations` that names no json/jsonb (SQLite: JSON) column of the final schema
	JSON_TYPES_KEY_NAMES_NO_JSON_COLUMN: {
		code: 2408,
		msg: ["jsonTypes key ", " names no ", " column"],
	},

	// JSON-12: a string-literal key that the object type of a typed JSON value does not have
	UNKNOWN_JSON_KEY: {
		code: 2309,
		msg: ["Unknown JSON key ", " in ", ""],
		placedBy: "name",
	},

	// Type System Errors
	// Type Compatibility
	INCOMPATIBLE_TYPES_IN_COMPARISON: {
		code: 2500,
		msg: ["Incompatible types in comparison"],
	},
	INCOMPATIBLE_TYPES_IN_ARITHMETIC: {
		code: 2501,
		msg: ["Incompatible types in arithmetic"],
		placedBy: "operand",
	},
	INCOMPATIBLE_TYPES_IN_CASE: {
		code: 2502,
		msg: ["Incompatible types in CASE"],
	},
	INCOMPATIBLE_TYPES_IN_BETWEEN: {
		code: 2503,
		msg: ["Incompatible types in BETWEEN"],
	},
	INCOMPATIBLE_TYPES_IN_IN_LIST: {
		code: 2504,
		msg: ["Incompatible types in IN list"],
	},
	INCOMPATIBLE_TYPES_IN_IN_SUBQUERY: {
		code: 2505,
		msg: ["Incompatible types in IN subquery"],
	},
	OBSOLETE_2506_INCOMPATIBLE_TYPES_IN_JOIN_ON: {
		code: 2506,
		msg: ["Obsolete, no longer reported: Incompatible types in JOIN ON"],
	},
	VALUE_NOT_IN_ENUM: {
		code: 2511,
		msg: ["'", "' is not a value of enum ", ""],
	},
	COLUMN_TYPE_MISMATCH: {
		code: 2510,
		msg: ["column `", "` is ", ""],
	},
	INCOMPATIBLE_VALUE_TYPE_FOR_COLUMN: {
		code: 2507,
		msg: ["Incompatible value type for column ", ""],
	},
	INSERT_SELECT_TYPE_MISMATCH_FOR_COLUMN: {
		code: 2508,
		msg: ["INSERT...SELECT type mismatch for column ", ""],
	},

	// 2509: the second argument is `NullHint` when null was passed, else empty (src/core/sql-query-types.ts)
	INCOMPATIBLE_PARAMETER_VALUE_TYPE: {
		code: 2509,
		msg: ["Incompatible value type for parameter ", "", ""],
	},
	// PARAM-23: an array value for a parameter the SQL gives one value; the hint is the dialect's list idiom
	PARAMETER_TAKES_ONE_VALUE_NOT_ARRAY: {
		code: 2512,
		msg: ["Parameter ", " takes one value, not an array; for a list use ", ""],
	},
	// EXPR-31 (cites EXPR-20 for the code): a WHEN value of a simple CASE that cannot be compared with the CASE operand
	INCOMPATIBLE_TYPES_IN_CASE_WHEN_VALUE: {
		code: 2513,
		msg: ["Incompatible types in CASE WHEN value"],
	},
	// PGT-41: a string literal against a boolean that PostgreSQL's boolean input rejects
	BOOLEAN_LITERAL_INVALID: {
		code: 2515,
		msg: ["'", "' is not a boolean value; use true or false"],
	},
	// SEL-41: `ORDER BY :col` sorts by the parameter's value, not by a column
	PARAMETER_IN_ORDER_BY: {
		code: 2514,
		msg: [
			"A parameter in ORDER BY sorts by a constant value; to choose a column use CASE ",
			" WHEN 'name' THEN name END",
		],
	},
	// JSON-13 (SPEC-Q: the spec says 2500, which is the comparison error): SQLite's JSON functions reject a BLOB value
	JSON_BLOB_VALUE: {
		code: 2516,
		msg: ["", " cannot hold a BLOB value"],
	},

	// Boolean Type Errors
	EXPRESSION_MUST_BE_BOOLEAN: {
		code: 2600,
		msg: ["Expression must be boolean, but has a type ", "."],
	},
	CASE_WHEN_MUST_BE_BOOLEAN: {
		code: 2601,
		msg: ["CASE WHEN must be boolean"],
	},
	NOT_REQUIRES_BOOLEAN_OPERAND: {
		code: 2602,
		msg: ["NOT requires a boolean operand"],
	},
	NOT_ARGUMENT_MUST_BE_BOOLEAN_NOT_NULL: {
		code: 2603,
		msg: ["NOT argument must be boolean, not NULL"],
	},
	AND_OPERANDS_MUST_BE_BOOLEAN: {
		code: 2604,
		msg: ["AND operands must be boolean"],
	},
	OR_OPERANDS_MUST_BE_BOOLEAN: {
		code: 2605,
		msg: ["OR operands must be boolean"],
	},
	NULL_NOT_VALID_BOOLEAN_OPERAND: {
		code: 2606,
		msg: ["NULL is not a valid boolean operand (use IS NULL)"],
	},
	ROW_VALUE_ONLY_IN_COMPARISON: {
		code: 2607,
		msg: [
			"A row value `(a, b, …)` is only allowed compared with another row value or a subquery (`=`, `<`, `IN`, `IS DISTINCT FROM`) or, in PostgreSQL, tested with `IS [NOT] NULL`; compare its items one by one elsewhere",
		],
	},
	ROW_VALUES_DIFFER_IN_LENGTH: {
		code: 2608,
		msg: ["Row values in a comparison must have the same number of elements: ", " and ", ""],
	},
	OBSOLETE_2609_IS_TRUE_NEEDS_BOOLEAN: {
		code: 2609,
		msg: ["IS TRUE needs a boolean operand (EXPR-12: a non-boolean operand of IS TRUE is 5002 / 5003)"],
	},

	// NULL Handling
	NULL_NOT_ALLOWED_NOT_NULL_COLUMN: {
		code: 2700,
		msg: ["NULL not allowed for NOT NULL column ", ""],
	},
	NULL_NOT_ALLOWED_ARITHMETIC: {
		code: 2701,
		msg: ["NULL not allowed in arithmetic"],
	},
	NULL_NOT_ALLOWED_IN_BETWEEN: {
		code: 2702,
		msg: ["NULL not allowed in BETWEEN"],
	},
	NULL_NOT_ALLOWED_IN_LIKE: {
		code: 2703,
		msg: ["NULL not allowed in LIKE"],
	},
	USE_IS_NULL_INSTEAD_OF_EQUALS_NULL: {
		code: 2704,
		msg: ["Use IS NULL instead of = null"],
	},

	// Text/String Operations
	CONCAT_REQUIRES_AT_LEAST_ONE_TEXT_OPERAND: {
		code: 2800,
		msg: ["|| requires at least one text operand"],
	},
	CANNOT_CONCATENATE_ARRAY_WITH_TEXT: {
		code: 2801,
		msg: ["Cannot concatenate array with text"],
	},
	CANNOT_CONCATENATE_TEXT_WITH_ARRAY: {
		code: 2802,
		msg: ["Cannot concatenate text with array"],
	},
	LIKE_LEFT_OPERAND_MUST_BE_TEXT: {
		code: 2803,
		msg: ["LIKE left operand must be text"],
	},
	// EXPR-Q6: text || <any non-array type> is text, so 2804 and 2805 are retired
	OBSOLETE_2804_CANNOT_CONCATENATE_TEXT_WITH_TYPE: {
		code: 2804,
		msg: ["Obsolete, no longer reported: Cannot concatenate text with a type"],
	},
	OBSOLETE_2805_CANNOT_CONCATENATE_TYPE_WITH_TEXT: {
		code: 2805,
		msg: ["Obsolete, no longer reported: Cannot concatenate a type with text"],
	},
	LIKE_PATTERN_MUST_BE_TEXT: {
		code: 2806,
		msg: ["LIKE pattern must be text"],
	},
	OBSOLETE_2807_FUNCTION_EXPECTS_TEXT_ARGUMENT: {
		code: 2807,
		msg: ["Obsolete, no longer reported: Function expects text argument"],
	},

	// Numeric Operations
	UNARY_MINUS_REQUIRES_A_NUMBER: {
		code: 2900,
		msg: ["Unary minus requires a number"],
	},

	// Array Operations
	CANNOT_DETERMINE_TYPE_OF_EMPTY_ARRAY: {
		code: 3000,
		msg: ["Cannot determine type of empty array"],
	},
	ANY_ALL_SOME_REQUIRES_ARRAY_OR_SUBQUERY: {
		code: 3001,
		msg: ["ANY/ALL/SOME requires an array or subquery"],
	},

	// Subquery Type Errors
	SCALAR_SUBQUERY_MUST_PROJECT_EXACTLY_ONE_COLUMN: {
		code: 3100,
		msg: ["Scalar subquery must project exactly one column"],
	},
	// FN-56
	ARRAY_SUBQUERY_ONE_COLUMN: {
		code: 3104,
		msg: ["ARRAY subquery must project exactly one column"],
	},
	IN_SUBQUERY_MUST_PROJECT_EXACTLY_ONE_COLUMN: {
		code: 3101,
		msg: ["IN subquery must project exactly one column"],
	},
	SCALAR_SUBQUERY_COLUMN_INFERENCE_FAILED: {
		code: 3102,
		msg: [
			"Cannot infer the column of this scalar subquery; select exactly one column, or cast the result (internal inference failed)",
		],
	},
	IN_SUBQUERY_COLUMN_INFERENCE_FAILED: {
		code: 3103,
		msg: [
			"Cannot infer the column of this IN subquery; select exactly one column, or cast the result (internal inference failed)",
		],
	},

	// Semantic/Constraint Errors
	// Duplicate/Existence Checks
	SCHEMA_ALREADY_EXISTS_USE_IF_NOT_EXISTS: {
		code: 3200,
		msg: ["Schema already exists; use IF NOT EXISTS"],
	},
	SCHEMA_DOES_NOT_EXIST_USE_IF_EXISTS: {
		code: 3201,
		msg: ["Schema does not exist; use IF EXISTS"],
	},
	TABLE_ALREADY_EXISTS_USE_IF_NOT_EXISTS: {
		code: 3202,
		msg: ["Table already exists; use IF NOT EXISTS"],
	},
	TABLE_DOES_NOT_EXIST: {
		code: 3203,
		msg: ["Table does not exist"],
	},
	TABLE_DOES_NOT_EXIST_USE_IF_EXISTS: {
		code: 3204,
		msg: ["Table does not exist; use IF EXISTS"],
	},
	TYPE_ALREADY_EXISTS_USE_IF_NOT_EXISTS: {
		code: 3205,
		msg: ["Type already exists; use IF NOT EXISTS"],
	},
	TYPE_DOES_NOT_EXIST_USE_IF_EXISTS: {
		code: 3206,
		msg: ["Type does not exist; use IF EXISTS"],
	},
	TYPE_DOES_NOT_EXIST_OR_IS_NOT_AN_ENUM_USE_IF_EXISTS: {
		code: 3207,
		msg: ["Type does not exist; use IF EXISTS"],
	},
	COLUMN_ALREADY_EXISTS: {
		code: 3208,
		msg: ["Column ", " already exists"],
	},
	COLUMN_DOES_NOT_EXIST: {
		code: 3209,
		msg: ["Column ", " does not exist"],
	},
	DUPLICATE_WITH_CLAUSE_NAME: {
		code: 3210,
		msg: ["Duplicate WITH clause name"],
	},
	VIEW_OR_TABLE_ALREADY_EXISTS_IN_SCHEMA: {
		code: 3211,
		msg: ["View or table already exists in schema"],
	},
	TYPE_IS_IN_USE_BY_A_COLUMN: {
		code: 3212,
		msg: ["Type is used by a column; drop the column first or use CASCADE"],
	},
	COLUMN_IS_REFERENCED_BY_A_FOREIGN_KEY: {
		code: 3213,
		msg: ["Column ", " is referenced by the foreign key ", "; drop the constraint first or use CASCADE"],
	},
	TABLE_IS_REFERENCED_BY_A_FOREIGN_KEY: {
		code: 3214,
		msg: ["Table ", " is referenced by the foreign key ", "; drop the constraint first or use CASCADE"],
	},
	TYPE_ALREADY_EXISTS: {
		code: 3215,
		msg: ["Type ", " already exists; pick another name or drop that type first"],
	},
	ALTER_TYPE_OF_A_TYPE_THAT_IS_NO_ENUM: {
		code: 3216,
		msg: ["Type ", " is not an enum; ALTER TYPE changes enums only here: drop the type and create it again"],
	},
	// PGT-49: partitioned tables
	PARTITION_INHERITED_COLUMN_CHANGE: {
		code: 3217,
		msg: ["Cannot change inherited column ", " of partition ", "; change it on the parent table"],
	},
	PARTITION_KEY_COLUMN_CHANGE: {
		code: 3218,
		msg: ["Column ", " is part of the partition key of ", ""],
	},
	// PGT-73: a column merged from INHERITS sources with different types; the first part names the statement that
	// failed, `CREATE TABLE c` or `ALTER TABLE p ADD COLUMN a` (one code, two texts: AddColumns,
	// src/parser/parse-create-table-inherits.ts; #463)
	INHERITED_COLUMN_TYPE_CLASH: {
		code: 3219,
		msg: ["", ": ", ""],
	},
	// PGT-73: DROP TABLE of a table with INHERITS children
	TABLE_HAS_CHILD_TABLES: {
		code: 3220,
		msg: ["Table ", " has child tables (", "); drop them first or use CASCADE"],
	},
	// PGT-73: ALTER TABLE ONLY of a parent with an action that must reach its children
	ALTER_ONLY_MUST_REACH_CHILDREN: {
		code: 3221,
		msg: ["ALTER TABLE ONLY ", ": ", " must reach its child tables (", "); leave out ONLY"],
	},

	// Constraint Violations
	MISSING_NOT_NULL_COLUMN_IN_INSERT: {
		code: 3300,
		msg: ["Missing NOT NULL column ", " in INSERT"],
	},
	INSERT_COLUMN_LIST_MUST_NOT_BE_EMPTY: {
		code: 3301,
		msg: ["INSERT column list must not be empty"],
	},
	ON_CONFLICT_COLUMN_LIST_MUST_NOT_BE_EMPTY: {
		code: 3302,
		msg: ["ON CONFLICT column list must not be empty"],
	},
	IN_LIST_MUST_NOT_BE_EMPTY: {
		code: 3303,
		msg: ["IN list must not be empty"],
	},
	EMPTY_ENUM_VALUES_LIST_IN_CREATE_TYPE: {
		code: 3304,
		msg: ["Empty enum values list in CREATE TYPE"],
	},
	ENUM_VALUE_ALREADY_EXISTS: {
		code: 3305,
		msg: ["Enum value already exists"],
	},
	TYPE_IS_NOT_A_DOMAIN: {
		code: 3308,
		msg: ["Type is not a domain; use DROP TYPE"],
	},
	ENUM_VALUE_DOES_NOT_EXIST: {
		code: 3307,
		msg: ["", " is not a value of the enum"],
	},

	DUPLICATE_COLUMN_IN_WRITE: {
		code: 3306,
		msg: ["Column ", " is listed more than once in ", ""],
	},

	// SELECT Constraints
	OBSOLETE_3400_SELECT_STAR_MUST_BE_THE_ONLY_PROJECTION_IN_THE_LIST: {
		code: 3400,
		msg: ["SELECT * must be the only projection in the list"],
	},
	SELECT_STAR_REQUIRES_A_SINGLE_FROM_TABLE: {
		code: 3401,
		msg: ["SELECT * requires a single FROM table", ""],
	},
	SCALAR_EXPRESSION_IN_SELECT_REQUIRES_AS_ALIAS: {
		code: 3402,
		msg: ["Scalar expression in SELECT requires AS alias"],
	},
	GROUPED_SELECT_REQUIRES_COLUMN_TO_APPEAR_IN_GROUP_BY_OR_INSIDE_AN_AGGREGATE: {
		code: 3403,
		msg: ["Grouped SELECT requires column to appear in GROUP BY or inside an aggregate", ""],
	},
	AMBIGUOUS_UNQUALIFIED_COLUMN: {
		code: 3404,
		msg: ["Ambiguous unqualified column ", ""],
	},
	QUALIFIED_TABLE_STAR_IS_ONLY_VALID_IN_SELECT_LISTS: {
		code: 3405,
		msg: ["Qualified table .* is only valid in SELECT lists"],
	},
	SELECT_RESULT_COLUMN_INDEX_OUT_OF_BOUNDS: {
		code: 3406,
		msg: ["SELECT result column index out of bounds"],
	},
	SELECT_RESULT_MISSING_COLUMN: {
		code: 3407,
		msg: ["SELECT result missing column"],
	},
	SET_OPERATION_COLUMN_COUNT_MISMATCH: {
		code: 3408,
		msg: ["Each ", " query must have the same number of columns"],
	},
	SET_OPERATION_INCOMPATIBLE_TYPES: {
		code: 3409,
		msg: ["Incompatible types in ", " for column ", ""],
	},
	DUPLICATE_OUTPUT_COLUMN: {
		code: 3410,
		msg: ["Duplicate output column ", "; use AS to give one of them an alias"],
	},
	JOIN_USING_COLUMN_NOT_FOUND: {
		code: 3411,
		msg: ["Column ", " specified in USING clause does not exist in both join sides"],
	},
	EXPECTED_SELECT_AFTER_SET_OPERATOR: {
		code: 3412,
		msg: ["Expected SELECT after UNION, INTERSECT or EXCEPT"],
		placedBy: "stop",
	},
	CTE_COLUMN_LIST_MISMATCH: {
		code: 3413,
		msg: ["WITH query ", " has a different number of columns than its column list"],
	},
	ORDER_OR_LIMIT_BEFORE_SET_OPERATOR: {
		code: 3416,
		msg: [
			"ORDER BY, LIMIT, OFFSET and FETCH go after the last SELECT of a UNION, INTERSECT or EXCEPT, not before it",
		],
	},
	// SEL-40: rows of a VALUES CTE body with different numbers of values
	VALUES_ROW_LENGTH_MISMATCH: {
		code: 3417,
		msg: ["All VALUES rows must have the same number of values"],
	},
	// SEL-44: PostgreSQL rejects a locking clause with GROUP BY, HAVING, DISTINCT, aggregates, window functions, set operations
	LOCKING_CLAUSE_NOT_ALLOWED: {
		code: 3418,
		msg: ["", " is not allowed with ", ""],
	},
	// #310: an aggregate call in WHERE or JOIN ON (both engines reject it; HAVING and subqueries may hold one)
	AGGREGATE_NOT_ALLOWED_IN_CLAUSE: {
		code: 3420,
		msg: ["Aggregate functions are not allowed in ", ""],
	},

	// PGT-52
	GROUPING_ARGUMENT_NOT_GROUP_KEY: {
		code: 3419,
		msg: ["Arguments of GROUPING must be GROUP BY keys"],
	},

	COMPOUND_ORDER_BY_NOT_AN_OUTPUT_COLUMN: {
		code: 3414,
		msg: [
			"ORDER BY after UNION, INTERSECT or EXCEPT can only use the output columns of the result: name one by its name or position",
		],
	},

	// Statement Constraints
	INSERT_SELECT_COLUMN_COUNT_MISMATCH: {
		code: 3500,
		msg: ["INSERT...SELECT column count mismatch"],
	},
	STREAM_REQUIRES_A_ROW_RETURNING_STATEMENT: {
		code: 3501,
		msg: ["stream() requires a row-returning statement (SELECT or RETURNING clause)"],
	},
	DROP_TABLE_TARGETS_A_VIEW_USE_DROP_VIEW: {
		code: 3502,
		msg: ["DROP TABLE targets a view; use DROP VIEW"],
	},
	ALTER_TABLE_APPLIES_ONLY_TO_BASE_TABLES: {
		code: 3503,
		msg: ["ALTER TABLE applies only to base tables"],
	},
	TABLE_KEY_MISMATCH_IN_ALTER_TABLE: {
		code: 3504,
		msg: ["ALTER TABLE target not found (internal parser error; please report this SQL as a dbtyper issue)"],
	},
	COLUMN_RENAME_FAILED: {
		code: 3505,
		msg: ["Cannot rename the column: check that the old name exists and the new name is not taken"],
	},
	DROP_VIEW_TARGETS_A_TABLE_USE_DROP_TABLE: {
		code: 3510,
		msg: ["DROP VIEW targets a table; use DROP TABLE"],
	},
	VIEW_DOES_NOT_EXIST_USE_IF_EXISTS: {
		code: 3511,
		msg: ["View does not exist; use IF EXISTS"],
	},
	CANNOT_WRITE_GENERATED_COLUMN: {
		code: 3512,
		msg: ["Cannot write generated column ", " in ", ""],
	},

	CANNOT_WRITE_VIEW: {
		code: 3513,
		msg: ["Cannot write to view ", " in ", "; writing to views is not supported"],
	},

	NO_TYPESCRIPT_TYPE_FOR_SQL_TYPE: {
		code: 3506,
		msg: ["No TypeScript type for SQL type ", " in the driver's type map; select it with a cast, e.g. ", ""],
		placedBy: "none",
	},

	// Function Constraints
	THIS_FUNCTION_TAKES_NO_ARGUMENTS: {
		code: 3600,
		msg: ["This function takes no arguments"],
	},
	FUNCTION_REQUIRES_AT_LEAST_ONE_ARGUMENT: {
		code: 3601,
		msg: ["Function requires at least one argument"],
	},
	ROW_NUMBER_TAKES_NO_ARGUMENTS: {
		code: 3602,
		msg: ["ROW_NUMBER() takes no arguments"],
	},
	RANK_DENSE_RANK_TAKES_NO_ARGUMENTS: {
		code: 3603,
		msg: ["RANK/DENSE_RANK takes no arguments"],
	},
	NOW_TAKES_NO_ARGUMENTS: {
		code: 3604,
		msg: ["now() takes no arguments"],
	},
	LAG_LEAD_REQUIRES_AT_LEAST_1_ARGUMENT: {
		code: 3605,
		msg: ["LAG/LEAD requires at least 1 argument"],
	},
	OBSOLETE_3606_INVALID_LAG_LEAD_ARGUMENTS: {
		code: 3606,
		msg: ["Obsolete, no longer reported: Invalid LAG/LEAD arguments"],
	},
	COALESCE_REQUIRES_AT_LEAST_ONE_ARGUMENT: {
		code: 3607,
		msg: ["coalesce() requires at least one argument"],
	},
	SUM_REQUIRES_AN_ARGUMENT: {
		code: 3608,
		msg: ["sum() requires an argument"],
	},
	ARRAY_APPEND_REQUIRES_2_ARGUMENTS: {
		code: 3609,
		msg: ["array_append requires 2 arguments"],
	},
	ARRAY_APPEND_EXPECTS_ARRAY_ELEMENT: {
		code: 3610,
		msg: ["array_append expects (array, element)"],
	},
	ARRAY_PREPEND_REQUIRES_2_ARGUMENTS: {
		code: 3611,
		msg: ["array_prepend requires 2 arguments"],
	},
	ARRAY_PREPEND_EXPECTS_ELEMENT_ARRAY: {
		code: 3612,
		msg: ["array_prepend expects (element, array)"],
	},
	ARRAY_LENGTH_REQUIRES_2_ARGUMENTS: {
		code: 3613,
		msg: ["array_length requires 2 arguments"],
	},
	ARRAY_LENGTH_EXPECTS_ARRAY_INTEGER: {
		code: 3614,
		msg: ["array_length expects (array, integer)"],
	},
	UNNEST_REQUIRES_1_ARGUMENT: {
		code: 3615,
		msg: ["unnest requires 1 argument"],
	},
	UNNEST_EXPECTS_AN_ARRAY: {
		code: 3616,
		msg: ["unnest expects an array"],
	},
	QUALIFIED_FUNCTION_NAMES_ARE_NOT_SUPPORTED: {
		code: 3617,
		msg: ["Qualified function names are not supported"],
	},
	STAR_IS_ONLY_ALLOWED_AS_COUNT_STAR_ARGUMENT: {
		code: 3618,
		msg: ["`*` is only allowed as COUNT(*) argument"],
	},
	UNKNOWN_FUNCTION: {
		code: 3619,
		msg: ["Unknown function: ", ""],
	},
	WINDOW_FUNCTION_REQUIRES_OVER_CLAUSE: {
		code: 3620,
		msg: ["Window function `", "` needs an OVER clause"],
	},
	// FN-38, FN-40: argument count and types of a declared function (`functions` of sqlMigrations, FN-36)
	DECLARED_FUNCTION_ARGUMENT_COUNT: {
		code: 3621,
		msg: ["Function ", " takes ", ", got ", ""],
	},
	DECLARED_FUNCTION_ARGUMENT_TYPE: {
		code: 3622,
		msg: ["Argument ", " of ", " must be ", ", got ", ""],
	},
	// FN-42
	TABLE_FUNCTION_OUTSIDE_FROM: {
		code: 3623,
		msg: ["", " returns a table; use it in FROM"],
	},
	// FN-44
	DECLARED_FUNCTION_IS_BUILT_IN: {
		code: 3624,
		msg: ["", " is a built-in ", " function; a declaration cannot replace it"],
	},
	UNKNOWN_TYPE_IN_FUNCTION_DECLARATION: {
		code: 3625,
		msg: ["Unknown type ", " in the declaration of ", ""],
	},
	DECLARED_OVERLOADS_DIFFER: {
		code: 3626,
		msg: ["Overloads of ", " must have the same kind and result form"],
	},
	// FN-51, FN-52: CREATE / DROP / ALTER FUNCTION on PostgreSQL
	SIGNATURE_IS_NOT_TYPED: {
		code: 3627,
		msg: ["Signature of ", " is not typed (", "); declare ", " in the functions map"],
	},
	FUNCTION_ALREADY_EXISTS: {
		code: 3628,
		msg: ["Function ", " already exists"],
	},
	FUNCTION_DOES_NOT_EXIST: {
		code: 3629,
		msg: ["Function ", ""],
	},
	// 3621…3629 are taken by the user-functions branch (#224)
	// JSON-3, JSON-13: PostgreSQL rejects both at run time
	JSON_OBJECT_ODD_ARGUMENTS: {
		code: 3630,
		msg: ["", " takes key/value pairs; got ", ""],
	},
	JSON_OBJECT_NULL_KEY: {
		code: 3631,
		msg: ["", " key must not be NULL"],
	},
	UNKNOWN_NAMED_ARGUMENT: {
		code: 3640,
		msg: ["`", "` is no parameter name dbtyper knows for ", "(); pass the argument by position"],
	},
	WITHIN_GROUP_NOT_ORDERED_SET: {
		code: 3641,
		msg: ["WITHIN GROUP is only for percentile_cont, percentile_disc and mode"],
	},
	ORDERED_SET_AGGREGATE_NEEDS_WITHIN_GROUP: {
		code: 3642,
		msg: ["", " needs WITHIN GROUP (ORDER BY <one expression>) and takes no OVER"],
	},
	NOT_AN_AGGREGATE_FUNCTION: {
		code: 3643,
		msg: ["", " is not an aggregate function"],
	},
	ORDERED_SET_AGGREGATE_ARGUMENT_TYPE: {
		code: 3644,
		msg: ["", ": ", ""],
	},
	AGGREGATE_ORDER_BY_IN_WINDOW_CALL: {
		code: 3645,
		msg: ["Aggregate ORDER BY is not allowed with OVER; order inside the window"],
	},
	FUNCTION_ARGUMENT_TYPE: {
		code: 3646,
		msg: ["", "() argument ", " must be ", ", got ", ""],
	},

	// #310: substr / substring with an argument count the engine rejects
	FUNCTION_TAKES_2_OR_3_ARGUMENTS: {
		code: 3647,
		msg: ["", " takes 2 or 3 arguments"],
	},

	// PGT-53: PostgreSQL "table … has n columns available but m columns specified"
	TOO_MANY_COLUMN_ALIASES_FOR_FUNCTION: {
		code: 3648,
		msg: ["Too many column aliases for function ", ": it has ", " columns"],
	},

	// #328 (PGT-29)
	// #376 (PGT-55): a pgvector type or function used before `CREATE EXTENSION vector`. Arg: the name.
	EXTENSION_NEEDED_PGVECTOR: {
		code: 3660,
		msg: ["", " comes from the pgvector extension; add CREATE EXTENSION vector to an earlier migration"],
	},
	// #376 (PGT-57): a pgvector operator whose operands it does not take. Args: operator, left type, right type.
	PGVECTOR_OPERATOR_OPERANDS: {
		code: 3661,
		msg: ["Operator ", " does not take ", " and ", ""],
	},
	// #364 (PGT-68): a statement that would change a built-in schema (PostgreSQL's information_schema). Arg: the schema.
	BUILTIN_SCHEMA_READ_ONLY: {
		code: 3649,
		msg: ["", " is built in and read-only"],
	},
	ROUND_TRUNC_NEEDS_NUMERIC: {
		code: 3650,
		msg: ["round(x, n) and trunc(x, n) exist only for numeric; cast the first argument, e.g. round(x::numeric, 2)"],
	},

	// #334 (PGT-45): a set-returning JSON function called with an argument that is not json / jsonb. Args: function, needed type, given type.
	FUNCTION_NEEDS_JSON_ARGUMENT: {
		code: 3651,
		msg: ["", " needs a ", " argument, got ", ""],
	},

	// DDL-Specific Errors
	// CREATE SCHEMA
	EXPECTED_SCHEMA_NAME_IN_CREATE_SCHEMA: {
		code: 3700,
		msg: ["Expected schema name in CREATE SCHEMA"],
		placedBy: "stop",
	},
	OBSOLETE_3701_EXPECTED_SEMICOLON_AFTER_SCHEMA_NAME_IN_CREATE_SCHEMA: {
		code: 3701,
		msg: ["Use EXPECTED_SEMICOLON with context parameter"],
	},
	EXPECTED_NOT_AFTER_IF_IN_CREATE_SCHEMA: {
		code: 3702,
		msg: ["Expected `not` after `IF` in CREATE SCHEMA"],
		placedBy: "stop",
	},
	EXPECTED_EXISTS_AFTER_IF_NOT_IN_CREATE_SCHEMA: {
		code: 3703,
		msg: ["Expected `exists` after `IF NOT` in CREATE SCHEMA"],
		placedBy: "stop",
	},

	// DROP SCHEMA
	EXPECTED_SCHEMA_NAME_IN_DROP_SCHEMA: {
		code: 3800,
		msg: ["Expected schema name in DROP SCHEMA"],
		placedBy: "stop",
	},
	OBSOLETE_3801_EXPECTED_SEMICOLON_AFTER_DROP_SCHEMA: {
		code: 3801,
		msg: ["Use EXPECTED_SEMICOLON with context parameter"],
	},
	EXPECTED_EXISTS_AFTER_IF_IN_DROP_SCHEMA: {
		code: 3802,
		msg: ["Expected `exists` after `IF` in DROP SCHEMA"],
		placedBy: "stop",
	},

	// CREATE VIEW
	EXPECTED_VIEW_NAME_IN_CREATE_VIEW: {
		code: 3900,
		msg: ["Expected view name in CREATE VIEW"],
		placedBy: "stop",
	},
	EXPECTED_VIEW_NAME_AFTER_DOT_IN_CREATE_VIEW: {
		code: 3901,
		msg: ["Expected view name after `.` in CREATE VIEW"],
		placedBy: "stop",
	},
	EXPECTED_AS_IN_CREATE_VIEW: {
		code: 3902,
		msg: ["Expected AS in CREATE VIEW"],
		placedBy: "stop",
	},
	EXPECTED_AS_OR_DOT_BEFORE_VIEW_NAME: {
		code: 3903,
		msg: ["Expected AS or `.` before view name"],
		placedBy: "stop",
	},
	EXPECTED_AS_AFTER_QUALIFIED_VIEW_NAME: {
		code: 3904,
		msg: ["Expected AS after qualified view name"],
		placedBy: "stop",
	},
	EXPECTED_NOT_AFTER_IF_IN_CREATE_VIEW: {
		code: 3908,
		msg: ["Expected `not` after `IF` in CREATE VIEW"],
		placedBy: "stop",
	},
	EXPECTED_EXISTS_AFTER_IF_NOT_IN_CREATE_VIEW: {
		code: 3909,
		msg: ["Expected `exists` after `IF NOT` in CREATE VIEW"],
		placedBy: "stop",
	},
	VIEW_COLUMN_LIST_MISMATCH: {
		code: 3910,
		msg: ["CREATE VIEW ", ": the column list has a different number of columns than the SELECT"],
	},
	DUPLICATE_VIEW_COLUMN: {
		code: 3911,
		// SCHEMA-17: the last argument is "more than once in the column list" or, #443, "in the column list and kept
		// from the SELECT" (one code, two texts: the registry keeps a code once)
		msg: ["CREATE VIEW ", ": column ", " is named ", ""],
	},
	VIEW_BLOCKS_RENAME_COLUMN: {
		code: 3912,
		msg: ["ALTER TABLE ", " RENAME COLUMN ", ": view ", " reads ", " through a view, CTE or subquery"],
	},
	VIEW_BLOCKS_DROP_COLUMN: {
		code: 3913,
		msg: ["ALTER TABLE ", " DROP COLUMN ", ": view ", " uses ", ""],
	},
	VIEW_CANNOT_BE_READ: {
		code: 3914,
		msg: ["View ", " can no longer be read: ", ""],
	},
	VIEW_BLOCKS_ALTER: {
		code: 3915,
		msg: ["ALTER TABLE ", ": view ", " can no longer be read: ", ""],
	},
	VIEW_BLOCKS_RENAME_USING_COLUMN: {
		code: 3916,
		msg: ["ALTER TABLE ", " RENAME COLUMN ", ": view ", " joins USING (", "), which needs ", " in both tables"],
	},

	// ALTER TYPE
	EXPECTED_EXISTS_AFTER_IF_IN_ALTER_TYPE: {
		code: 4000,
		msg: ["Expected `exists` after `IF` in ALTER TYPE"],
		placedBy: "stop",
	},
	EXPECTED_DOT_OR_ADD_IN_ALTER_TYPE: {
		code: 4001,
		msg: ["Expected `.` or `ADD` in ALTER TYPE"],
		placedBy: "stop",
	},
	EXPECTED_DOT_OR_SEMICOLON_AFTER_TYPE_NAME_IN_DROP_TYPE: {
		code: 4002,
		msg: ["Expected `.` or `;` after type name in DROP TYPE"],
		placedBy: "stop",
	},
	EXPECTED_TO_IN_RENAME_VALUE: {
		code: 4003,
		msg: ["Expected `TO` after the old label in ALTER TYPE … RENAME VALUE"],
		placedBy: "stop",
	},

	// Misc DDL
	EXPECTED_OPEN_PAREN_AFTER_QUALIFIED_TABLE_NAME: {
		code: 4100,
		msg: ["Expected `(` after qualified table name"],
		placedBy: "stop",
	},
	EXPECTED_NAME: {
		code: 4101,
		msg: ["Expected name"],
		placedBy: "stop",
	},
	EXPECTED_NAME_AFTER_DOT_IN_QUALIFIED_NAME: {
		code: 4102,
		msg: ["Expected name after `.` in qualified name"],
		placedBy: "stop",
	},
	EXPECTED_DOT_OR_KEYWORD_AFTER_NAME: {
		code: 4103,
		msg: ["Expected `.` or keyword after name"],
		placedBy: "stop",
	},
	// Group 4: EXPECTED_TYPE_NAME (consolidated from 6 codes)
	OBSOLETE_4104_EXPECTED_TYPE_NAME_GENERIC: {
		code: 4104,
		msg: ["Use EXPECTED_TYPE_NAME with context parameter"],
	},
	EXPECTED_TYPE_NAME: {
		code: 4105,
		msg: ["Expected type name ", ""],
		placedBy: "stop",
	},
	OBSOLETE_4106_EXPECTED_TYPE_NAME_AFTER_CAST_AS: {
		code: 4106,
		msg: ["Use EXPECTED_TYPE_NAME with context parameter"],
	},
	EXPECTED_DOT_OR_OPEN_PAREN_AFTER_TABLE_NAME: {
		code: 4107,
		msg: ["Expected `.` or `(` after table name"],
		placedBy: "stop",
	},
	SQLITE_HAS_NO_SCHEMAS_DEFAULT_SCHEMA: {
		code: 4108,
		msg: ['SQLite has no schemas: defaultSchema must be "main" or "temp"'],
	},

	// DML/Expression-Specific Errors
	// JOIN Operations
	// Group 5: JOIN-related EXPECTED_* (consolidated from 9 codes to 2)
	EXPECTED_JOIN_KEYWORD: {
		code: 4200,
		msg: ["Expected JOIN after ", ""],
		placedBy: "stop",
	},
	OBSOLETE_4201_EXPECTED_JOIN_AFTER_INNER: {
		code: 4201,
		msg: ["Use EXPECTED_JOIN_KEYWORD with context parameter"],
	},
	OBSOLETE_4202_EXPECTED_JOIN_AFTER_LEFT_OUTER: {
		code: 4202,
		msg: ["Use EXPECTED_JOIN_KEYWORD with context parameter"],
	},
	OBSOLETE_4203_EXPECTED_JOIN_AFTER_RIGHT_OUTER: {
		code: 4203,
		msg: ["Use EXPECTED_JOIN_KEYWORD with context parameter"],
	},
	OBSOLETE_4204_EXPECTED_JOIN_AFTER_FULL_OUTER: {
		code: 4204,
		msg: ["Use EXPECTED_JOIN_KEYWORD with context parameter"],
	},
	OBSOLETE_4205_EXPECTED_JOIN_KEYWORD_GENERIC: {
		code: 4205,
		msg: ["Use EXPECTED_JOIN_KEYWORD with context parameter"],
	},
	OBSOLETE_4206_EXPECTED_OUTER_OR_JOIN_AFTER_LEFT: {
		code: 4206,
		msg: ["Use EXPECTED_JOIN_KEYWORD with context parameter"],
	},
	OBSOLETE_4207_EXPECTED_OUTER_OR_JOIN_AFTER_RIGHT: {
		code: 4207,
		msg: ["Use EXPECTED_JOIN_KEYWORD with context parameter"],
	},
	OBSOLETE_4208_EXPECTED_OUTER_OR_JOIN_AFTER_FULL: {
		code: 4208,
		msg: ["Use EXPECTED_JOIN_KEYWORD with context parameter"],
	},
	EXPECTED_ON_AFTER_JOIN_TABLE: {
		code: 4209,
		msg: ["Expected ON after JOIN table"],
		placedBy: "stop",
	},
	OBSOLETE_4210_EXPECTED_ON_KEYWORD: {
		code: 4210,
		msg: ["Obsolete, no longer reported: Expected ON keyword"],
	},

	// CASE Expression
	OBSOLETE_4300_CASE_REQUIRES_AT_LEAST_ONE_WHEN: {
		code: 4300,
		msg: ["Obsolete, no longer reported: CASE requires at least one WHEN (the parser reads one WHEN before END)"],
	},
	EXPECTED_THEN_AFTER_CASE_WHEN: {
		code: 4301,
		msg: ["Expected THEN after CASE WHEN"],
		placedBy: "stop",
	},

	// BETWEEN/IN Operations
	EXPECTED_AND_BETWEEN_BETWEEN_BOUNDS: {
		code: 4400,
		msg: ["Expected AND between BETWEEN bounds"],
		placedBy: "stop",
	},
	EXPECTED_OPEN_PAREN_AFTER_IN: {
		code: 4401,
		msg: ["Expected `(` after IN"],
		placedBy: "stop",
	},
	EXPECTED_COMMA_OR_CLOSE_PAREN_IN_IN_LIST: {
		code: 4402,
		msg: ["Expected `,` or `)` in IN list"],
		placedBy: "stop",
	},

	// CAST Operations
	EXPECTED_OPEN_PAREN_AFTER_CAST: {
		code: 4500,
		msg: ["Expected `(` after CAST"],
		placedBy: "stop",
	},
	EXPECTED_CLOSE_PAREN_AFTER_CAST_TYPE: {
		code: 4501,
		msg: ["Expected `)` after CAST type"],
		placedBy: "stop",
	},
	EXPECTED_AS_IN_CAST: {
		code: 4502,
		msg: ["Expected AS in CAST"],
		placedBy: "stop",
	},
	// EXPR-32: boolean to smallint, bigint, numeric or a float type (canonical name); `integer` casts are accepted
	CANNOT_CAST_BOOLEAN_TO_INTEGER: {
		code: 4503,
		msg: ["Cannot cast boolean to ", ""],
	},
	// EXPR-32: smallint, bigint, numeric or a float type to boolean
	CANNOT_CAST_INTEGER_TO_BOOLEAN: {
		code: 4504,
		msg: ["Cannot cast ", " to boolean"],
	},

	// Window Functions
	EXPECTED_OPEN_PAREN_AFTER_OVER: {
		code: 4600,
		msg: ["Expected ( after OVER"],
		placedBy: "stop",
	},
	EXPECTED_CLOSE_PAREN_AFTER_OVER_CLAUSE: {
		code: 4601,
		msg: ["Expected ) after OVER clause"],
		placedBy: "stop",
	},
	EXPECTED_PARTITION_BY_OR_ORDER_BY_IN_OVER_CLAUSE: {
		code: 4602,
		msg: ["Expected PARTITION BY or ORDER BY in OVER clause"],
		placedBy: "stop",
	},
	EXPECTED_ORDER_BY_OR_CLOSE_PAREN_AFTER_PARTITION_BY: {
		code: 4603,
		msg: ["Expected ORDER BY or ) after PARTITION BY"],
		placedBy: "stop",
	},
	UNKNOWN_WINDOW: {
		code: 4604,
		msg: ["Unknown window: ", ""],
	},
	DUPLICATE_WINDOW_NAME: {
		code: 4605,
		msg: ["Duplicate window name: ", ""],
	},
	WINDOW_ALREADY_HAS_PARTITION_BY: {
		code: 4606,
		msg: ["Window ", " already has PARTITION BY; OVER cannot add one"],
	},
	WINDOW_ALREADY_HAS_ORDER_BY: {
		code: 4607,
		msg: ["Window ", " already has ORDER BY; OVER cannot add one"],
	},
	WINDOW_HAS_FRAME_CLAUSE: {
		code: 4608,
		msg: ["Window ", " has a frame clause; OVER cannot add or copy one"],
	},
	WINDOW_CLAUSE_MISPLACED: {
		code: 4609,
		msg: ["WINDOW clause must come after HAVING and before ORDER BY"],
	},

	// Array Operations
	EXPECTED_CLOSE_BRACKET_AFTER_ARRAY_SUBSCRIPT: {
		code: 4700,
		msg: ["Expected `]` after array subscript"],
		placedBy: "stop",
	},
	EXPECTED_COMMA_OR_CLOSE_BRACKET_IN_ARRAY_CONSTRUCTOR: {
		code: 4701,
		msg: ["Expected `,` or `]` in ARRAY constructor"],
		placedBy: "stop",
	},
	EXPECTED_CLOSE_BRACKET_AFTER_OPEN_BRACKET_IN_ARRAY_TYPE: {
		code: 4702,
		msg: ["Expected ] after [ in array type"],
		placedBy: "stop",
	},

	// Operators
	EXPECTED_OPEN_PAREN_AFTER_OPERATOR: {
		code: 4800,
		msg: ["Expected `(` after OPERATOR"],
		placedBy: "stop",
	},
	EXPECTED_CLOSE_PAREN_AFTER_OPERATOR_OPEN_PAREN: {
		code: 4801,
		msg: ["Expected ) after OPERATOR("],
		placedBy: "stop",
	},
	EXPECTED_OPERATOR_AFTER_OPERATOR_OPEN_PAREN: {
		code: 4802,
		msg: ["Expected operator after OPERATOR("],
		placedBy: "stop",
	},
	EXPECTED_OPEN_PAREN_AFTER_ANY_ALL_SOME: {
		code: 4803,
		msg: ["Expected ( after ANY/ALL/SOME"],
		placedBy: "stop",
	},
	EXPECTED_CLOSE_PAREN_AFTER_ANY_ALL_SOME_EXPRESSION: {
		code: 4804,
		msg: ["Expected ) after ANY/ALL/SOME expression"],
		placedBy: "stop",
	},

	// EXISTS/Subquery
	EXPECTED_OPEN_PAREN_AFTER_EXISTS: {
		code: 4900,
		msg: ["Expected `(` after EXISTS"],
		placedBy: "stop",
	},
	EXPECTED_CLOSE_PAREN_AFTER_SUBQUERY: {
		code: 4901,
		msg: ["Expected `)` after subquery"],
		didYouMean: "UNEXPECTED_TOKEN",
		placedBy: "stop",
	},

	// Misc Expression
	EXPECTED_COMMA_OR_CLOSE_PAREN_IN_ARGUMENT_LIST: {
		code: 5000,
		msg: ["Expected `,` or `)` in argument list"],
		placedBy: "stop",
	},
	EXPECTED_CLOSE_PAREN_AFTER_FUNCTION_NAME_IN_DEFAULT: {
		code: 5001,
		msg: ["Expected `)` after function name in DEFAULT"],
		placedBy: "stop",
	},
	EXPECTED_NULL_AFTER_IS: {
		code: 5002,
		msg: ["Expected NULL after IS"],
		placedBy: "stop",
	},
	EXPECTED_LIKE_IN_OR_BETWEEN_AFTER_NOT: {
		code: 5009,
		msg: ["Expected LIKE, IN or BETWEEN after NOT"],
		placedBy: "stop",
	},
	EXPRESSION_NESTED_TOO_DEEP: {
		code: 5020,
		msg: [
			"Parentheses, function calls and CASE are nested more than ",
			" levels deep; simplify the expression or split the query",
		],
	},
	EXPRESSION_CHAIN_TOO_LONG: {
		code: 5021,
		msg: ["More than ", " chained `-` operators; split the expression into parenthesized groups"],
	},
	EXPECTED_COLLATION_NAME: {
		code: 5022,
		msg: ["Expected a collation name after COLLATE"],
		placedBy: "stop",
	},
	EXPECTED_FROM_AFTER_IS_DISTINCT: {
		code: 5008,
		msg: ["Expected FROM after IS DISTINCT"],
		placedBy: "stop",
	},
	EXPECTED_NULL_AFTER_IS_NOT: {
		code: 5003,
		msg: ["Expected NULL after IS NOT"],
		placedBy: "stop",
	},
	EXPECTED_NULL_AFTER_DROP_NOT: {
		code: 5004,
		msg: ["Expected NULL after DROP NOT"],
		placedBy: "stop",
	},
	EXPECTED_CLOSE_PAREN_AFTER_STAR: {
		code: 5005,
		msg: ["Expected `)` after `*`"],
		placedBy: "stop",
	},
	EXPECTED_CLOSE_PAREN: {
		code: 5006,
		msg: ["Expected `)`"],
		placedBy: "stop",
	},
	UNSUPPORTED_PARENTHESIZED_EXPRESSION: {
		code: 5007,
		msg: [
			"Unsupported parenthesized expression; rewrite it without the parentheses or as a subquery, or use queryUntyped",
		],
	},

	// Type/Data Specific Errors
	// VARCHAR/NUMERIC
	EXPECTED_CLOSE_PAREN_AFTER_VARCHAR_LENGTH: {
		code: 5100,
		msg: ["Expected ) after VARCHAR length"],
		placedBy: "stop",
	},
	EXPECTED_NUMBER_FOR_VARCHAR_LENGTH: {
		code: 5101,
		msg: ["Expected number for VARCHAR length"],
		placedBy: "stop",
	},
	EXPECTED_CLOSE_PAREN_AFTER_NUMERIC_SCALE: {
		code: 5102,
		msg: ["Expected ) after NUMERIC scale"],
		placedBy: "stop",
	},
	EXPECTED_COMMA_OR_CLOSE_PAREN_AFTER_NUMERIC_PRECISION: {
		code: 5103,
		msg: ["Expected , or ) after NUMERIC precision"],
		placedBy: "stop",
	},
	EXPECTED_PRECISION_NUMBER: {
		code: 5104,
		msg: ["Expected precision number"],
		placedBy: "stop",
	},
	EXPECTED_SCALE_NUMBER: {
		code: 5105,
		msg: ["Expected scale number"],
		placedBy: "stop",
	},

	// FETCH/LIMIT
	EXPECTED_FIRST_OR_NEXT_AFTER_FETCH: {
		code: 5300,
		msg: ["Expected FIRST or NEXT after FETCH"],
		placedBy: "stop",
	},
	EXPECTED_ROW_OR_ROWS_IN_FETCH: {
		code: 5301,
		msg: ["Expected ROW or ROWS in FETCH"],
		placedBy: "stop",
	},
	EXPECTED_ONLY_AFTER_FETCH_ROW: {
		code: 5302,
		msg: ["Expected ONLY after FETCH … ROW"],
		placedBy: "stop",
	},
	EXPECTED_ONLY_AFTER_FETCH_ROWS: {
		code: 5303,
		msg: ["Expected ONLY after FETCH … ROWS"],
		placedBy: "stop",
	},

	// Misc
	EXPECTED_TO_IN_RENAME_COLUMN: {
		code: 5400,
		msg: ["Expected TO in RENAME COLUMN"],
		placedBy: "stop",
	},
	EXPECTED_OLD_COLUMN_NAME_IN_RENAME_COLUMN: {
		code: 5401,
		msg: ["Expected old column name in RENAME COLUMN"],
		placedBy: "stop",
	},
	EXPECTED_NEW_COLUMN_NAME_AFTER_TO_IN_RENAME_COLUMN: {
		code: 5402,
		msg: ["Expected new column name after TO in RENAME COLUMN"],
		placedBy: "stop",
	},
	UNSUPPORTED_ALTER_COLUMN_SET_CLAUSE: {
		code: 5403,
		msg: ["Unsupported ALTER COLUMN SET clause"],
	},
	UNSUPPORTED_ALTER_COLUMN_DROP_CLAUSE: {
		code: 5404,
		msg: ["Unsupported ALTER COLUMN DROP clause"],
	},
	UNSUPPORTED_ALTER_TABLE_ACTION: {
		code: 5405,
		msg: ["Unsupported ALTER TABLE action; run this statement with queryUntyped"],
	},
	UNEXPECTED_END_IN_CREATE_TYPE_ENUM_BODY: {
		code: 5406,
		msg: ["Unexpected end in CREATE TYPE enum body"],
		placedBy: "stop",
	},
	EXPECTED_COMMA_OR_CLOSE_PAREN_AFTER_DEFAULT_VALUE: {
		code: 5407,
		msg: ["Expected `,` or `)` after DEFAULT value"],
		placedBy: "stop",
	},
	EXPECTED_COMMA_WHERE_OR_END_AFTER_ON_CONFLICT_SET: {
		code: 5408,
		msg: ["Expected `,`, WHERE, or end after ON CONFLICT SET"],
		placedBy: "stop",
	},
	// #245: `ALTER TABLE … RENAME CONSTRAINT old TO new`
	EXPECTED_CONSTRAINT_NAME_IN_RENAME_CONSTRAINT: {
		code: 5409,
		msg: ["Expected constraint name ", " in RENAME CONSTRAINT"],
		placedBy: "stop",
	},
	EXPECTED_TO_IN_RENAME_CONSTRAINT: {
		code: 5410,
		msg: ["Expected TO in RENAME CONSTRAINT"],
		placedBy: "stop",
	},

	// Compile-time limits (LIM-9; src/parser/statement-limits.ts). 1919, 2407, 5020 and 5021 keep their codes (ERR-7).
	STATEMENT_TOO_MANY_TOKENS: {
		code: 5500,
		msg: ["A statement may have at most ", " tokens; split it or use ", ""],
	},
	QUERY_NESTED_TOO_DEEP: {
		code: 5502,
		msg: [
			"Queries may be nested at most ",
			" levels deep (scalar subqueries in the select list: ",
			"); flatten them or use ",
			"",
		],
	},
	TABLE_TOO_MANY_COLUMNS: {
		code: 5503,
		msg: ["A table may have at most ", " columns; split it into two tables"],
	},
	SCRIPT_TOO_MANY_CREATE_TABLES: {
		code: 5505,
		msg: ["A migration script may have at most ", " CREATE TABLE statements; split it into several migrations"],
	},

	// Migration/Untyped step Errors (SCHEMA-35)
	UNTYPED_EFFECT_DATA_STATEMENT: {
		code: 6000,
		msg: [
			"The effect of an untyped migration states schema changes only; ",
			" is not one. Put data changes in the migration's SQL",
		],
	},
	UNTYPED_EFFECT_NOT_LITERAL: {
		code: 6001,
		msg: [
			"The effect of an untyped migration must be a string literal or migration(...), so that dbtyper can read it",
		],
	},
	UNTYPED_EFFECT_EMPTY: {
		code: 6002,
		msg: ["The effect of an untyped migration has no statements; leave it out if the migration changes no schema"],
	},

	// Runtime/Database object Errors: thrown by the database object at run time (src/core/runtime-schema.ts)
	INVALID_SCHEMA_NAME_FOR_WITH_SCHEMA: {
		code: 6100,
		msg: ["Invalid schema name for withSchema: ", ""],
	},
	SCHEMA_PLACEHOLDER_WITHOUT_WITH_SCHEMA: {
		code: 6101,
		msg: ['The SQL uses the schema placeholder "$schema"; call withSchema(name) first'],
	},

	// Internal error. Usage: FormatError<Errors["INTERNAL_ERROR"], [42]>
	// Internal error code is unique for every usage of INTERNAL_ERROR for debug purpose.
	INTERNAL_ERROR: { code: 9999, msg: ["INTERNAL_ERROR", ""] },
} as const satisfies Record<string, ErrorDescription>

type ErrorArgs<ED extends ErrorDescription> = Tuple<
	string | number | boolean,
	Dec<ED["msg"]["length"]> extends infer N extends TupleSize ? N : never
>

type JoinWithArgs<Msg extends readonly string[], Args extends (string | number | boolean)[]> = Msg extends readonly [
	infer First extends string,
	...infer Rest extends string[],
]
	? Args extends readonly [
			infer Arg extends string | number | boolean,
			...infer RestArgs extends (string | number | boolean)[],
		]
		? Rest extends []
			? `${First}${Arg}`
			: `${First}${Arg}${JoinWithArgs<Rest, RestArgs>}`
		: Rest extends []
			? First
			: `${First}${JoinWithArgs<Rest, []>}`
	: ""

// Array.from, not iterator helpers: the shipped lib is ES2024 (tsconfig.build.json, #348).
const duplicateCodes = Array.from(Map.groupBy(Object.entries(errors), ([, e]) => e.code))
	.map(
		([code, entries]) =>
			entries.length > 1 && `Error codes ${entries.map(([id]) => id).join(", ")} have the same id "${code}"`,
	)
	.filter(Boolean)
	.join("; ")

if (duplicateCodes) {
	throw new Error(duplicateCodes)
}
