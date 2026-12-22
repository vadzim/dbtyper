import type {
	PeekToken,
	SkipToken,
	CreateParserMonad,
	TokenWithRecordedProbes,
	TokenEotWithDialectError,
} from "../lexer/parser-monad.ts"
import type { EffectOnlyFlag, ParserSyntax, SingleStatementFlag } from "../core/dialect.ts"
import type { TokenEot } from "../lexer/sql-lexer.ts"
import type { TokenKey } from "../lexer/sql-lexer.ts"
import type { ParserMonad } from "../lexer/parser-monad.ts"
import type { DbtyperErrorShape, FormatError, Errors, StatementPlace } from "../dbtyper-error.ts"
import type { JsqlDatabaseShape } from "../core/jsql-shapes.ts"
import type { NeverClosedOr, SkipToStatementEnd, StoppedInsideStatement } from "./skip-statement.ts"
import type { EmptyExpressionParams, ExpressionParamsShape } from "./parse-expression.ts"
import type { Inc } from "../core/type-utils.ts"
import type { Count, CountAdd } from "../core/text-measure.ts"
import type { ParseStatementOrEffect } from "./effect-statement.ts"
import type { SchemaPlaceholderError } from "./schema-placeholder.ts"
import type {
	ErrorWithSecondStatement,
	FirstErrorStatement,
	PlacedAtStop,
	WithDoubleQuoteHint,
} from "./statement-errors.ts"
import type { DdlMarker, ConcatErrors } from "./parse-sql-statement-other.ts"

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
	Seen extends Count = "", // ERR-16: the statements before `Tokens`, empty ones not counted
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
						Seen,
						ErrorStatement
				  > extends [
						infer Rest extends ParserMonad,
						infer NewDb extends JsqlDatabaseShape,
						infer NewError extends DbtyperErrorShape | null,
						infer NewResult,
						infer NewErrorStatement extends StatementPlace | null,
						infer NewSeen extends Count,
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
						NewErrorStatement,
						NewSeen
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
 * ERR-16, ERR-19: `ErrorStatement` is the statement of the first error ({@link FirstErrorStatement}); `Seen` counts the
 * statements before `Tokens`, empty ones not (`Depth` counts them all: they cost depth too).
 */
type ApplyParsedStatementsInner<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Params extends ExpressionParamsShape,
	Error extends DbtyperErrorShape | null,
	Result,
	Single extends boolean,
	Effect extends boolean,
	Seen extends Count,
	ErrorStatement extends StatementPlace | null,
	Depth extends number = 0,
> = Depth extends StatementsPerBatch
	? [Tokens, Db, Error, Result, ErrorStatement, Seen]
	: PeekToken<Tokens> extends TokenEot
		? [Tokens, Db, Error, Result, ErrorStatement, Seen]
		: PeekToken<Tokens> extends TokenKey<";">
			? // STMT-8: an empty statement is ignored and does not replace the previous result; ERR-16: nor counted in `Seen`
				ApplyParsedStatementsInner<
					SkipToken<Tokens>,
					Db,
					Params,
					Error,
					Result,
					Single,
					Effect,
					Seen,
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
					? StoppedInsideStatement<
							PeekToken<Tokens, "after">,
							PeekToken<Rest>,
							PeekToken<Rest, "after">
						> extends true
						? // to the statement's end, past a closing bracket never opened (#388)
							PeekToken<Tokens, "stream"> extends [infer Kept extends ParserMonad]
							? SkipToStatementEnd<Kept> extends [infer End extends ParserMonad, null]
								? ApplyAfterFailedStatement<
										End,
										NewDB,
										Params,
										ConcatErrors<
											ErrorWithSecondStatement<Single, Error, Result>,
											NeverClosedOr<
												PeekToken<Tokens, "stream">,
												PlacedAtStop<
													NewResult,
													PeekToken<Tokens, "after">,
													PeekToken<Rest>,
													PeekToken<Rest, "place">
												>
											>
										>,
										Single,
										Effect,
										CountAdd<Seen, 1>,
										FirstErrorStatement<
											Error,
											ErrorStatement,
											PeekToken<Tokens, "place">,
											PeekToken<End, "place">,
											Seen,
											Db,
											PeekToken<Tokens>
										>,
										Depth
									>
								: never
							: never
						: ApplyAfterFailedStatement<
								Rest,
								NewDB,
								Params,
								ConcatErrors<
									ErrorWithSecondStatement<Single, Error, Result>,
									NeverClosedOr<
										PeekToken<Tokens, "stream">,
										PlacedAtStop<
											NewResult,
											PeekToken<Tokens, "after">,
											PeekToken<Rest>,
											PeekToken<Rest, "place">
										>
									>
								>,
								Single,
								Effect,
								CountAdd<Seen, 1>,
								FirstErrorStatement<
									Error,
									ErrorStatement,
									PeekToken<Tokens, "place">,
									PeekToken<Rest, "place">,
									Seen,
									Db,
									PeekToken<Tokens>
								>,
								Depth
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
									CountAdd<Seen, 1>,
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
									CountAdd<Seen, 1>,
									FirstErrorStatement<
										Error,
										ErrorStatement,
										PeekToken<Tokens, "place">,
										PeekToken<Rest, "place">,
										Seen,
										Db,
										PeekToken<Tokens>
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
								CountAdd<Seen, 1>,
								ErrorStatement,
								Inc<Depth>
							>
				: never

/** The statement loop after a failed statement, at `Next` (#384: its end when it stopped inside it). */
type ApplyAfterFailedStatement<
	Next extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Params extends ExpressionParamsShape,
	Error extends DbtyperErrorShape | null,
	Single extends boolean,
	Effect extends boolean,
	Seen extends Count,
	ErrorStatement extends StatementPlace | null,
	Depth extends number,
> = ApplyParsedStatementsInner<Next, Db, Params, Error, null, Single, Effect, Seen, ErrorStatement, Inc<Depth>>
