import type { ErrorAt, PeekToken, SkipToken } from "../lexer/parser-monad.ts"
import type { DbDialectOnlyError, DialectFact, OtherDialectFormError } from "../core/dialect.ts"
import type { TokenEot } from "../lexer/sql-lexer.ts"
import type { TokenIdent } from "../lexer/sql-lexer.ts"
import type { TokenKey } from "../lexer/sql-lexer.ts"
import type { ParserMonad } from "../lexer/parser-monad.ts"
import type { DbtyperErrorShape, FormatError, Errors } from "../dbtyper-error.ts"
import type { JsqlDatabaseShape } from "../core/jsql-shapes.ts"
import type { DeclareJsonColumns } from "../core/json-types.ts"
import type { ParseAlterTable } from "./parse-alter-table.ts"
import type { ParseAlterType } from "./parse-alter-type.ts"
import type { ParseCreateDomain } from "./parse-create-domain.ts"
import type { ParseCreateExtension } from "./parse-create-extension.ts"
import type { ParseCreateFunction } from "./parse-create-function.ts"
import type { ParseAlterFunction, ParseDropFunction } from "./parse-drop-function.ts"
import type { ParseCreateSchema } from "./parse-create-schema.ts"
import type { ParseCreateVirtualTable } from "./parse-create-virtual-table.ts"
import type { ParseCreateTable } from "./parse-create-table.ts"
import type { ParseCreateType } from "./parse-create-type.ts"
import type { ParseCreateView } from "./parse-create-view.ts"
import type { ParseDropSchema } from "./parse-drop-schema.ts"
import type { ParseDropTable } from "./parse-drop.ts"
import type { ParseDropType } from "./parse-drop.ts"
import type { ParseDropView, ParseDropDomain } from "./parse-drop.ts"
import type { ParseCreateIndex, ParseDropIndex } from "./parse-index.ts"
import type { ParseSkipStatement, ParseSkipTrigger, SkipBracketedUntil, SkipFailedStatement } from "./skip-statement.ts"
import type { ParseDoBlock } from "./parse-do-block.ts"
import type { EmptyExpressionParams, ExpressionParamsShape } from "./parse-expression-ast.ts"
import type { RenameUntracked, StatementVerb, UnknownFormError, UnknownStatementError } from "./statement-keywords.ts"

/** The result of a statement that returns no rows and no row list (DDL, skipped statements). */
export type DdlMarker = { returning: null; ddl: true }

/** STMT-20: a skipped statement keeps its first word, so `stream` of it can name it in the 3501 message. */
type SkippedMarker<Keyword extends string> = DdlMarker & { skipped: Keyword }

/**
 * SCHEMA-6, STMT-Q5: DDL and skipped statements return no rows and no row list: a `query` of one is `unknown`, unlike
 * INSERT/UPDATE/DELETE without RETURNING (CORE-13, `[]`). A successful result is replaced by the marker `{ ddl: true }`.
 */
export type AsDdlResult<
	Rest extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Result,
	Keyword extends string = never,
> = Result extends DbtyperErrorShape
	? [Rest, Db, Result]
	: // JSON-10: a chain with `jsonTypes` declares the JSON columns this statement created (src/core/json-types.ts)
		[
			Rest,
			Db extends { json_types: unknown } ? DeclareJsonColumns<Db> : Db,
			[Keyword] extends [never]
				? DdlMarker
				: Result extends { kind: "skipped-statement" }
					? SkippedMarker<Keyword>
					: DdlMarker,
		]

/**
 * A statement no parser handles (STMT-18, STMT-19): a known statement keyword is skipped (but the words of the
 * `unsupportedStatements` fact, ATTACH / DETACH in SQLite, are errors, SQLT-24); any other leading word is a compile error with a hint (never skipped silently).
 */
export type ParseOtherStatement<Tokens extends ParserMonad, Db extends JsqlDatabaseShape> =
	PeekToken<Tokens> extends { value: infer Word extends string }
		? Lowercase<Word> extends DialectFact<Db, "unsupportedStatements">[number]
			? SkipFailedStatement<Tokens, Db, FormatError<Errors["SQLITE_UNSUPPORTED_STATEMENT"], [Uppercase<Word>]>>
			: SkipKnownOrFail<Tokens, Db, DialectFact<Db, "skippedStatements">>
		: SkipKnownOrFail<Tokens, Db, DialectFact<Db, "skippedStatements">>

type SkipKnownOrFail<Tokens extends ParserMonad, Db extends JsqlDatabaseShape, Known extends readonly string[]> =
	PeekToken<Tokens> extends TokenEot
		? ParseSkipStatement<Tokens, Db>
		: PeekToken<Tokens> extends { value: infer Word extends string }
			? Lowercase<Word> extends Known[number]
				? Lowercase<Word> extends "do"
					? ParseDoBlock<Tokens, Db> // PGT-42
					: ParseSkipStatement<Tokens, Db>
				: Lowercase<Word> extends DialectFact<Db, "otherDialectForms">["statements"]
					? // DSEL-7: a statement of the other engine is not a typo
						SkipFailedStatement<Tokens, Db, OtherDialectFormError<Db, Uppercase<Word>>>
					: SkipFailedStatement<Tokens, Db, UnknownStatementError<Word, Known>>
			: ParseSkipStatement<Tokens, Db>

export type ConcatErrors<
	Errors extends DbtyperErrorShape | null,
	Result extends DbtyperErrorShape,
> = Errors extends DbtyperErrorShape ? Errors : Result

/**
 * The second word of CREATE / ALTER / DROP (#158): a parsed form, a skipped form of the dialect (`skippedForms`), or an
 * error. `Tokens` is at the second word.
 */
type SkipStatementForm<Tokens extends ParserMonad, Db extends JsqlDatabaseShape, Verb extends StatementVerb> =
	PeekToken<Tokens> extends TokenKey<";"> | TokenEot
		? SkipFailedStatement<Tokens, Db, FormatError<Errors["EXPECTED_STATEMENT_FORM"], [Verb]>>
		: PeekToken<Tokens> extends { value: infer Word extends string }
			? Lowercase<Word> extends DialectFact<Db, "skippedForms">[Verb][number]
				? Verb extends "alter"
					? Lowercase<Word> extends keyof RenameUntracked
						? SkipAlterUnlessRename<SkipToken<Tokens>, Db, Lowercase<Word>>
						: ParseSkipStatement<Tokens, Db>
					: ParseSkipStatement<Tokens, Db>
				: Lowercase<Word> extends DialectFact<Db, "otherDialectForms">[Verb]
					? SkipFailedStatement<
							Tokens,
							Db,
							OtherDialectFormError<Db, `${Uppercase<Verb>} ${Uppercase<Word>}`>
						>
					: SkipFailedStatement<
							Tokens,
							Db,
							UnknownFormError<Verb, Word, DialectFact<Db, "skippedForms">[Verb]>
						>
			: ParseSkipStatement<Tokens, Db>

/** STMT-Q2: `ALTER VIEW | MATERIALIZED VIEW | SCHEMA … RENAME …` would leave the typed schema behind: an error. */
type SkipAlterUnlessRename<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Word extends keyof RenameUntracked,
> =
	SkipBracketedUntil<Tokens, TokenKey<"rename" | ";"> | TokenEot> extends [infer R extends ParserMonad, infer Res]
		? Res extends DbtyperErrorShape
			? [SkipToken<R>, Db, Res]
			: PeekToken<R> extends TokenKey<"rename">
				? SkipFailedStatement<
						R,
						Db,
						FormatError<
							Errors["UNTRACKED_SCHEMA_CHANGE"],
							[
								`ALTER ${Word extends "materialized" ? "MATERIALIZED VIEW" : Uppercase<Word>} … RENAME`,
								RenameUntracked[Word],
							]
						>
					>
				: [SkipToken<R>, Db, Res]
		: never

export type ParseAlter<Tokens extends ParserMonad, Db extends JsqlDatabaseShape> =
	PeekToken<Tokens> extends TokenKey<"table">
		? ParseAlterTable<Tokens, Db>
		: PeekToken<Tokens> extends TokenKey<"type">
			? ParseAlterType<SkipToken<Tokens>, Db>
			: IsFunctionWord<Db, PeekToken<Tokens>> extends true
				? ParseAlterFunction<SkipToken<Tokens>, Db> // FN-52
				: SkipStatementForm<Tokens, Db, "alter">

/** `FUNCTION` where the dialect declares functions by `CREATE FUNCTION` (`createFunction` fact, FN-47). */
type IsFunctionWord<Db, Tok> =
	DialectFact<Db, "createFunction"> extends true
		? Tok extends TokenKey<"function"> | TokenIdent<"function">
			? true
			: false
		: false

/**
 * CREATE forms. One-dialect forms need no condition here: the phrase table (src/core/dialect-constructs.ts) reports
 * `CREATE OR REPLACE`, `MATERIALIZED`, `UNLOGGED`, `DOMAIN` in a SQLite chain (DSEL-5), and they are parsed as in
 * PostgreSQL. Only TEMP reads a fact (`tempObjects`, SQLT-23, SQLT-25).
 */
export type ParseCreate<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Params extends ExpressionParamsShape = EmptyExpressionParams,
> =
	PeekToken<Tokens> extends TokenKey<"table">
		? ParseCreateTable<SkipToken<Tokens>, Db, Params>
		: PeekToken<Tokens> extends TokenKey<"schema">
			? // CREATE SCHEMA of a chain without schemas is the other-dialect error of the phrase table (1900, SQLT-26)
				ParseCreateSchema<SkipToken<Tokens>, Db>
			: PeekToken<Tokens> extends TokenKey<"type">
				? ParseCreateType<SkipToken<Tokens>, Db>
				: PeekToken<Tokens> extends TokenKey<"view">
					? ParseCreateView<SkipToken<Tokens>, Db, Params>
					: PeekToken<Tokens> extends TokenIdent<"domain"> | TokenKey<"domain">
						? ParseCreateDomain<SkipToken<Tokens>, Db>
						: PeekToken<Tokens> extends TokenIdent<"temp" | "temporary">
							? ParseCreateTemp<SkipToken<Tokens>, Db, Params>
							: PeekToken<Tokens> extends TokenIdent<"trigger">
								? // `CREATE TRIGGER … BEGIN … END` (SQLT-23) is one statement; without BEGIN it ends at `;`
									ParseSkipTrigger<SkipToken<Tokens>, Db>
								: PeekToken<Tokens> extends TokenKey<"virtual"> | TokenIdent<"virtual">
									? // PGT-38: SQLite-only in another chain
										DbDialectOnlyError<Db, "sqlite-virtual-table"> extends infer E extends
											DbtyperErrorShape
										? SkipToken<Tokens> extends infer R0 extends ParserMonad // ERR-18 (#393)
											? SkipFailedStatement<
													R0,
													Db,
													ErrorAt<E, PeekToken<Tokens, "place">, PeekToken<R0, "place">>
												>
											: never
										: ParseCreateVirtualTable<SkipToken<Tokens>, Db> // SQLT-57, SQLT-64
									: ParseCreateNamedForm<Tokens, Db, Params>

/** PGT-20: `CREATE OR REPLACE VIEW`, `CREATE MATERIALIZED VIEW` (typed as a view), `CREATE UNLOGGED TABLE`. */
type ParseCreateNamedForm<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Params extends ExpressionParamsShape,
> =
	PeekToken<Tokens> extends TokenKey<"or">
		? SkipToken<Tokens> extends infer R1 extends ParserMonad
			? PeekToken<R1> extends TokenKey<"replace">
				? SkipToken<R1> extends infer R2 extends ParserMonad
					? PeekToken<R2> extends TokenKey<"view">
						? ParseCreateView<SkipToken<R2>, Db, Params, false, true>
						: IsFunctionWord<Db, PeekToken<R2>> extends true
							? ParseCreateFunction<SkipToken<R2>, Db, true> // FN-52
							: PeekToken<R2> extends TokenIdent<"trigger">
								? ParseSkipTrigger<SkipToken<R2>, Db>
								: SkipStatementForm<R2, Db, "create">
					: never
				: UnknownTwoWordForm<R1, Db, "create", "or">
			: never
		: PeekToken<Tokens> extends TokenIdent<"materialized">
			? SkipToken<Tokens> extends infer R1 extends ParserMonad
				? PeekToken<R1> extends TokenKey<"view">
					? ParseCreateView<SkipToken<R1>, Db, Params>
					: UnknownTwoWordForm<R1, Db, "create", "materialized">
				: never
			: PeekToken<Tokens> extends TokenIdent<"unlogged">
				? SkipToken<Tokens> extends infer R1 extends ParserMonad
					? PeekToken<R1> extends TokenKey<"table">
						? ParseCreateTable<SkipToken<R1>, Db, Params>
						: UnknownTwoWordForm<R1, Db, "create", "unlogged">
					: never
				: PeekToken<Tokens> extends TokenKey<"extension"> | TokenIdent<"extension">
					? ParseCreateExtension<SkipToken<Tokens>, Db> // PGT-55: `vector` makes pgvector's types known
					: PeekToken<Tokens> extends TokenKey<"index" | "unique">
						? ParseCreateIndex<Tokens, Db> // SQLT-74: index names are kept for INDEXED BY (`trackedIndexes`)
						: IsFunctionWord<Db, PeekToken<Tokens>> extends true
							? ParseCreateFunction<SkipToken<Tokens>, Db, false> // FN-47
							: SkipStatementForm<Tokens, Db, "create">

/** `CREATE MATERIALIZED <not VIEW>` and the like: `Tokens` is at the word after `First`. */
type UnknownTwoWordForm<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Verb extends StatementVerb,
	First extends string,
> = SkipFailedStatement<
	Tokens,
	Db,
	FormatError<
		Errors["UNKNOWN_STATEMENT_FORM"],
		[Uppercase<Verb>, PeekToken<Tokens> extends { value: infer W extends string } ? `${First} ${W}` : First]
	>
>

/** `CREATE TEMP|TEMPORARY TABLE|VIEW|TRIGGER` where temp objects are typed (`tempObjects`), else an error (STMT-Q2). */
type ParseCreateTemp<Tokens extends ParserMonad, Db extends JsqlDatabaseShape, Params extends ExpressionParamsShape> =
	DialectFact<Db, "tempObjects"> extends true
		? PeekToken<Tokens> extends TokenKey<"table">
			? ParseCreateTable<SkipToken<Tokens>, Db, Params, true>
			: PeekToken<Tokens> extends TokenKey<"view">
				? ParseCreateView<SkipToken<Tokens>, Db, Params, true>
				: PeekToken<Tokens> extends TokenIdent<"trigger">
					? ParseSkipTrigger<SkipToken<Tokens>, Db>
					: SkipStatementForm<Tokens, Db, "create">
		: SkipFailedStatement<
				Tokens,
				Db,
				FormatError<
					Errors["UNTRACKED_SCHEMA_CHANGE"],
					["CREATE TEMP", "Create a regular table, or run it with queryUntyped outside the migrations"]
				>
			>

export type ParseDrop<Tokens extends ParserMonad, Db extends JsqlDatabaseShape> =
	PeekToken<Tokens> extends TokenKey<"table">
		? ParseDropTable<SkipToken<Tokens>, Db>
		: PeekToken<Tokens> extends TokenKey<"schema">
			? DialectFact<Db, "schemaStatements"> extends true
				? ParseDropSchema<SkipToken<Tokens>, Db>
				: SkipFailedStatement<Tokens, Db, FormatError<Errors["SQLITE_NO_SCHEMAS"], []>>
			: PeekToken<Tokens> extends TokenKey<"type">
				? ParseDropType<SkipToken<Tokens>, Db>
				: PeekToken<Tokens> extends TokenKey<"view">
					? ParseDropView<SkipToken<Tokens>, Db>
					: PeekToken<Tokens> extends TokenIdent<"domain"> | TokenKey<"domain">
						? ParseDropDomain<SkipToken<Tokens>, Db>
						: PeekToken<Tokens> extends TokenIdent<"materialized"> // PGT-20
							? SkipToken<Tokens> extends infer R1 extends ParserMonad
								? PeekToken<R1> extends TokenKey<"view">
									? ParseDropView<SkipToken<R1>, Db>
									: UnknownTwoWordForm<R1, Db, "drop", "materialized">
								: never
							: PeekToken<Tokens> extends TokenKey<"index">
								? ParseDropIndex<SkipToken<Tokens>, Db> // SQLT-74
								: IsFunctionWord<Db, PeekToken<Tokens>> extends true
									? ParseDropFunction<SkipToken<Tokens>, Db> // FN-52
									: SkipStatementForm<Tokens, Db, "drop">
