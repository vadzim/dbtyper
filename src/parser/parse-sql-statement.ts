import type {
	PeekToken,
	SkipToken,
	CreateParserMonad,
	TokenWithRecordedProbes,
	TokenEotWithDialectError,
} from "../lexer/parser-monad.ts"
import type { EffectOnlyFlag, ParserSyntax, SingleStatementFlag } from "../core/dialect.ts"
import type { TokenEot } from "../lexer/sql-lexer.ts"
import type { TokenIdent } from "../lexer/sql-lexer.ts"
import type { TokenKey } from "../lexer/sql-lexer.ts"
import type { ParserMonad } from "../lexer/parser-monad.ts"
import type { DbtyperError, DbtyperErrorShape, FormatError, Errors, StatementPlace } from "../dbtyper-error.ts"
import type { JsqlDatabaseShape } from "../core/jsql-shapes.ts"
import type { ParseDelete } from "./parse-delete.ts"
import type { ParseInsert } from "./parse-insert.ts"
import type { ParseSelectStatement } from "./parse-select.ts"
import type { ParseParenQuery } from "./parse-select-set-op.ts"
import type { ParseUpdate } from "./parse-update.ts"
import type { ParseWithStatement } from "./parse-select-cte.ts"
import type { SkipFailedStatement, StatementEnd } from "./skip-statement.ts"
import type { EmptyExpressionParams, ExpressionParamsShape } from "./parse-expression.ts"
import type { Inc } from "../core/type-utils.ts"
import type { ParseStatementOrEffect } from "./effect-statement.ts"
import type { SchemaPlaceholderError } from "./schema-placeholder.ts"
import type { ErrorLeadArgs } from "./error-message-args.ts"
import type {
	DdlMarker,
	AsDdlResult,
	ParseOtherStatement,
	ConcatErrors,
	ParseAlter,
	ParseCreate,
	ParseDrop,
} from "./parse-sql-statement-other.ts"

export type ApplyStatements<
	Db extends JsqlDatabaseShape,
	Text extends string,
	Params extends ExpressionParamsShape | null = null,
	Syntax extends ParserSyntax = "",
> =
	ApplyParsedStatements<
		CreateParserMonad<Text, Syntax>,
		Db,
		Params extends null ? EmptyExpressionParams : Params,
		null,
		null,
		[Extract<Syntax, SingleStatementFlag>] extends [never] ? false : true,
		[Extract<Syntax, EffectOnlyFlag>] extends [never] ? false : true
	> extends [
		infer Rest extends ParserMonad,
		infer NewDB extends JsqlDatabaseShape,
		infer Error extends DbtyperErrorShape | null,
		infer Result,
		...unknown[],
	]
		? [
				NewDB,
				// DSEL-5, DSEL-6: other-dialect syntax the lexer met is the root cause; it wins over parser errors.
				PeekToken<Rest> extends TokenEotWithDialectError<infer DialectError>
					? DialectError
					: // RUN-58: the schema placeholder naming anything but a schema comes before resolution errors
						SchemaPlaceholderError<Db, Text, Syntax> extends infer P extends DbtyperErrorShape
						? P
						: Error extends null
							? null
							: WithDoubleQuoteHint<Error, Text>,
				Result extends { returning: unknown }
					? [keyof Result["returning"]] extends [never]
						? Result extends { ddl: true }
							? Result extends { skipped: string }
								? Result // STMT-20: keeps the keyword of a skipped statement
								: DdlMarker
							: { returning: null }
						: { returning: { [K in keyof Result["returning"]]: Result["returning"][K] } }
					: { returning: null },
				// #234: the parameters typed where they stand (src/core/param-probe-once.ts)
				PeekToken<SkipToken<Rest, "probes">> extends TokenWithRecordedProbes<infer Probes> ? Probes : [],
			]
		: never

/**
 * ERR-25: an unknown column (UNKNOWN_COLUMN) the text wrote in double quotes gets the hint that double quotes are
 * identifiers (`values ("internal")` meant a string). Read on the error path only, and past the code test only for
 * that error; SQLite folds quoted names, so case is ignored.
 */
type WithDoubleQuoteHint<Error, Text extends string> = Error extends {
	__sql_parser_error_code__: Errors["UNKNOWN_COLUMN"]["code"]
	__sql_parser_error__: infer M extends string
}
	? ErrorLeadArgs<Error, Errors["UNKNOWN_COLUMN"]> extends [infer Name extends string, string]
		? Lowercase<Text> extends `${string}"${Lowercase<Name>}"${string}`
			? DbtyperError<
					Errors["UNKNOWN_COLUMN"]["code"],
					`${M}; double quotes are identifiers; use single quotes for strings`
				>
			: Error
		: Error
	: Error

/** PGT-42: the statements of a DO body (a stream of its own), applied as at the top level: `[rest, db, error, result]`. */
export type ApplyDoBodyStatements<Tokens extends ParserMonad, Db extends JsqlDatabaseShape> = ApplyParsedStatements<
	Tokens,
	Db,
	EmptyExpressionParams,
	null,
	null,
	false,
	false
>

/**
 * Two nested loops of 50 (BatchDepth outside, Depth inside) apply at most 2,500 statements per script. One
 * recursion over all statements ends in "Type instantiation is excessively deep" (commit 438cd53, #48), so the
 * loop is cut into batches; the 50 is TypeScript's instantiation depth in practice, not a rule of the product.
 * A longer script gets TOO_MANY_STATEMENTS (STMT-16).
 */
export type ApplyParsedStatements<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Params extends ExpressionParamsShape,
	Error extends DbtyperErrorShape | null,
	Result,
	Single extends boolean,
	Effect extends boolean,
	BatchDepth extends number = 0,
	ErrorStatement extends StatementPlace | null = null,
> =
	PeekToken<Tokens> extends TokenEot
		? [Tokens, Db, Error, Result, ErrorStatement]
		: // TLVL-4: StatementBatches batches of StatementsPerBatch statements dodge the instantiation depth limit (TS2589,
			// "excessively deep"); found by test/stress/migration-500-statements and migration-too-many-statements
			// (2501 statements, STMT-16). TOO_MANY_STATEMENTS (src/dbtyper-error.ts) says the product of the two.
			BatchDepth extends StatementBatches
			? // STMT-16: the script is too long to apply; say so instead of dropping the tail.
				[
					Tokens,
					Db,
					ConcatErrors<Error, FormatError<Errors["TOO_MANY_STATEMENTS"], [MaxStatements]>>,
					Result,
					ErrorStatement,
				]
			: ApplyParsedStatementsInner<
						Tokens,
						Db,
						Params,
						Error,
						Result,
						Single,
						Effect,
						BatchDepth,
						ErrorStatement
				  > extends [
						infer Rest extends ParserMonad,
						infer NewDb extends JsqlDatabaseShape,
						infer NewError extends DbtyperErrorShape | null,
						infer NewResult,
						infer NewErrorStatement extends StatementPlace | null,
				  ]
				? ApplyParsedStatements<
						Rest,
						NewDb,
						Params,
						NewError,
						NewResult,
						Single,
						Effect,
						Inc<BatchDepth>,
						NewErrorStatement
					>
				: never

/** TLVL-4: statements per batch, and batches per script: a script may have `StatementsPerBatch * StatementBatches` (2500) statements. */
type StatementsPerBatch = 50

type StatementBatches = 50

/** `StatementsPerBatch * StatementBatches`, for the message; test/stress/migration-too-many-statements (2501) breaks if the product changes. */
type MaxStatements = 2500

/**
 * TLVL-4: the `Depth extends StatementsPerBatch` bound below dodges the instantiation depth limit (TS2589);
 * the outer loop runs {@link StatementBatches} such batches (test/stress/migration-500-statements, migration-too-many-statements, STMT-16).
 * ERR-16, ERR-19: `ErrorStatement` is the statement of the first error ({@link FirstErrorStatement}).
 */
type ApplyParsedStatementsInner<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Params extends ExpressionParamsShape,
	Error extends DbtyperErrorShape | null,
	Result,
	Single extends boolean,
	Effect extends boolean,
	Batch extends number,
	ErrorStatement extends StatementPlace | null,
	Depth extends number = 0,
> = Depth extends StatementsPerBatch
	? [Tokens, Db, Error, Result, ErrorStatement]
	: PeekToken<Tokens> extends TokenEot
		? [Tokens, Db, Error, Result, ErrorStatement]
		: PeekToken<Tokens> extends TokenKey<";">
			? // STMT-8: an empty statement is ignored and does not replace the previous result
				ApplyParsedStatementsInner<
					SkipToken<Tokens>,
					Db,
					Params,
					Error,
					Result,
					Single,
					Effect,
					Batch,
					ErrorStatement,
					Inc<Depth>
				>
			: // SCHEMA-35: the effect of an untyped step allows no row or data statement
				ParseStatementOrEffect<Tokens, Db, Params, Effect> extends [
						infer Rest extends ParserMonad,
						infer NewDB extends JsqlDatabaseShape,
						infer NewResult,
				  ]
				? NewResult extends DbtyperErrorShape
					? ApplyParsedStatementsInner<
							Rest,
							NewDB,
							Params,
							ConcatErrors<ErrorWithSecondStatement<Single, Error, Result>, NewResult>,
							null,
							Single,
							Effect,
							Batch,
							FirstErrorStatement<
								Error,
								ErrorStatement,
								PeekToken<Tokens, "stream">,
								PeekToken<Rest, "stream">,
								[Batch, Depth]
							>,
							Inc<Depth>
						>
					: // STMT-22, #156: with the flag `single-statement` a statement that follows another one is an error
						Single extends true
						? [Error, Result] extends [null, null]
							? ApplyParsedStatementsInner<
									Rest,
									NewDB,
									Params,
									Error,
									NewResult,
									Single,
									Effect,
									Batch,
									ErrorStatement,
									Inc<Depth>
								>
							: ApplyParsedStatementsInner<
									Rest,
									NewDB,
									Params,
									ConcatErrors<Error, FormatError<Errors["MULTIPLE_STATEMENTS_IN_QUERY"], []>>,
									NewResult,
									Single,
									Effect,
									Batch,
									FirstErrorStatement<
										Error,
										ErrorStatement,
										PeekToken<Tokens, "stream">,
										PeekToken<Rest, "stream">,
										[Batch, Depth]
									>,
									Inc<Depth>
								>
						: ApplyParsedStatementsInner<
								Rest,
								NewDB,
								Params,
								Error,
								NewResult,
								Single,
								Effect,
								Batch,
								ErrorStatement,
								Inc<Depth>
							>
				: never

/**
 * ERR-16, ERR-19: the statement of the reported error: the first error wins (ConcatErrors), so the statement of the
 * first one, here the statement at `Start` when no error was found before, up to its `;` (`Stopped`: where its
 * parse stopped; both `PeekToken<M, "stream">`). Read on the error path only.
 */
type FirstErrorStatement<
	Error extends DbtyperErrorShape | null,
	ErrorStatement extends StatementPlace | null,
	Start,
	Stopped,
	Index extends readonly [number, number],
> = Error extends null
	? Start extends [infer S extends ParserMonad]
		? Stopped extends [infer R extends ParserMonad]
			? StatementEnd<R, Start> extends [infer End extends ParserMonad, null]
				? StatementPlace<PeekToken<S, "place">["after"], PeekToken<End, "place">, Index>
				: never
			: never
		: never
	: ErrorStatement

/**
 * STMT-22, #156: with the flag `single-statement` (a driver that runs only the first statement of a text) a statement
 * that follows another one is an error; the first error stays the reported one. A statement was parsed before when the
 * error or the result is set.
 */
type ErrorWithSecondStatement<
	Single extends boolean,
	Error extends DbtyperErrorShape | null,
	Result,
> = Single extends true
	? [Error, Result] extends [null, null]
		? Error
		: ConcatErrors<Error, FormatError<Errors["MULTIPLE_STATEMENTS_IN_QUERY"], []>>
	: Error

export type ParseSqlStatement<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Params extends ExpressionParamsShape = EmptyExpressionParams,
> =
	PeekToken<Tokens> extends TokenEot
		? [Tokens, Db, null]
		: PeekToken<Tokens> extends TokenKey<"alter">
			? ParseAlter<SkipToken<Tokens>, Db> extends [
					infer R extends ParserMonad,
					infer D extends JsqlDatabaseShape,
					infer Res,
				]
				? AsDdlResult<R, D, Res>
				: never
			: PeekToken<Tokens> extends TokenKey<"create">
				? ParseCreate<SkipToken<Tokens>, Db, Params> extends [
						infer R extends ParserMonad,
						infer D extends JsqlDatabaseShape,
						infer Res,
					]
					? AsDdlResult<R, D, Res>
					: never
				: PeekToken<Tokens> extends TokenKey<"drop">
					? ParseDrop<SkipToken<Tokens>, Db> extends [
							infer R extends ParserMonad,
							infer D extends JsqlDatabaseShape,
							infer Res,
						]
						? AsDdlResult<R, D, Res>
						: never
					: PeekToken<Tokens> extends TokenKey<"delete">
						? ParseDelete<SkipToken<Tokens>, Db, Params>
						: PeekToken<Tokens> extends TokenKey<"insert">
							? ParseInsert<SkipToken<Tokens>, Db, Params>
							: PeekToken<Tokens> extends TokenIdent<"with">
								? ParseWithStatement<Tokens, Db, Params> // SEL-20, DML-21
								: PeekToken<Tokens> extends TokenKey<"select">
									? ParseSelectStatement<SkipToken<Tokens>, Db, Params>
									: PeekToken<Tokens> extends TokenKey<"update">
										? ParseUpdate<SkipToken<Tokens>, Db, Params>
										: PeekToken<Tokens> extends TokenKey<"replace">
											? // SQLT-39: `REPLACE INTO` is `INSERT OR REPLACE INTO`
												ParseInsert<SkipToken<Tokens>, Db, Params>
											: PeekToken<Tokens> extends TokenKey<"(">
												? ParseParenthesizedQuery<SkipToken<Tokens>, Db, Params>
												: ParseOtherStatement<Tokens, Db> extends [
															infer R extends ParserMonad,
															infer D extends JsqlDatabaseShape,
															infer Res,
													  ]
													? // STMT-20: a skipped statement keeps its first word for the 3501 message of `stream`
														AsDdlResult<R, D, Res, StatementKeyword<PeekToken<Tokens>>>
													: never

/** #157: `(SELECT …) [UNION (SELECT …) …];` is typed like the query without the parentheses (`Tokens` after `(`). */
type ParseParenthesizedQuery<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Params extends ExpressionParamsShape,
> =
	ParseParenQuery<Tokens, Db, Params> extends [infer R2 extends ParserMonad, infer _Db, infer Res2]
		? Res2 extends DbtyperErrorShape
			? [R2, Db, Res2]
			: PeekToken<R2> extends TokenKey<";"> | TokenEot
				? [SkipToken<R2>, Db, Res2]
				: SkipFailedStatement<R2, Db, FormatError<Errors["EXPECTED_SEMICOLON"], ["SELECT"]>>
		: never

/** STMT-20: the first word of a statement, as the 3501 message of `stream` names it (`PRAGMA`, `EXPLAIN`). */
type StatementKeyword<Tok> = Tok extends { value: infer Word extends string } ? Uppercase<Word> : never
