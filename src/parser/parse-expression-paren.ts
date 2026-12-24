import type { TokenText } from "./error-message-args.ts"
import type { ParseExistsOperand } from "./parse-expression-relational.ts"
import type {
	AstBlob,
	AstCall,
	AstLeaf,
	AstNumber,
	AstParam,
	AstPositionalParamAt,
	AstScalarSubquery,
	AstString,
	ExprParseEnv,
	ScalarExprAst,
} from "./parse-expression-ast.ts"
import type { JsqlSelectStatementResult } from "../core/jsql-shapes.ts"
import type { Dec, Inc, MaxPositionalParams, OverParamLimit, ParseNumber } from "../core/type-utils.ts"
import type { DbtyperErrorShape, Errors, FormatError } from "../dbtyper-error.ts"
import type { DbDialectOnlyError } from "../core/dialect.ts"
import type { ErrorAt, ParserMonad, PeekToken, SkipToken } from "../lexer/parser-monad.ts"
import type {
	AsIdent,
	TokenIdent,
	TokenIndexedParam,
	TokenKey,
	TokenNumber,
	TokenParam,
	TokenString,
	TokenType,
} from "../lexer/sql-lexer.ts"
import type { ParseParenScalarSelect } from "./parse-select-subquery.ts"
import type { BracketErrorOr, SkipFailedExpressionWithEnv, UnclosedOr } from "./skip-statement.ts"
import type { ParseCastKeywordOperand, ParsePgCastSuffixTail } from "./parse-expression-cast.ts"
import type { ParseCaseAfterCaseKw } from "./parse-expression-predicates.ts"
import type { ParseOrAfterOperand, ParseOrScalarUntyped } from "./parse-expression-bool.ts"
import type { TryColumnOperandScalarUntyped } from "./parse-expression-arith.ts"
import type { ParseArrayCtorAfterArrayKw } from "./parse-expression-primary.ts"
import type { ParsePostfixArrayIndexTail } from "./parse-expression-postfix.ts"
import type { ParseRowCtor, ParseRowItemsFrom } from "./parse-expression-row.ts"

/**
 * How many parentheses, function calls and CASE expressions may nest in each other before the parser gives up with
 * a dbtyper error instead of TS2589 (#174, #180; spec: at least 8). Every level is a few levels of TypeScript's
 * instantiation depth (the expression parser, then the resolver); measured (TS 7.0.2, 2026-11-20): 10 levels of
 * `c1 + (…)` fit in a scalar subquery, the deepest common context, and 12 in a plain select list.
 * Redundant parentheses `((x))` are read in one step and do not count.
 */
type NestingLimit = 8

type ExpectedCloseParen = FormatError<Errors["EXPECTED_CLOSE_PAREN"], []>

/** EXPRESSION_NESTED_TOO_DEEP with the limit. */
export type NestedTooDeepError = FormatError<Errors["EXPRESSION_NESTED_TOO_DEEP"], [`${NestingLimit}`]>

/** `Env` one nesting level deeper (see {@link NestingLimit}); a condition stays one (SQLT-59: `where (t match ?)`). */
export type NestedEnv<Env extends ExprParseEnv> = EnvAtDepth<Env, [...DepthOf<Env>, 0]>

/** `Env` at the nesting depth `Depth`. */
type EnvAtDepth<Env extends ExprParseEnv, Depth extends readonly unknown[]> = Env extends { noPostfixNot: true }
	? { db: Env["db"]; params: Env["params"]; outerScope: Env["outerScope"]; noPostfixNot: true; depth: Depth }
	: Env extends { condition: true }
		? { db: Env["db"]; params: Env["params"]; outerScope: Env["outerScope"]; condition: true; depth: Depth }
		: Env extends { list: true }
			? { db: Env["db"]; params: Env["params"]; outerScope: Env["outerScope"]; list: true; depth: Depth }
			: { db: Env["db"]; params: Env["params"]; outerScope: Env["outerScope"]; depth: Depth }

type DepthOf<Env extends ExprParseEnv> = Env extends { depth: infer D extends readonly unknown[] } ? D : []

/** `true` when `Env` is {@link NestingLimit} levels deep. */
export type EnvDepthIsAtLimit<Env extends ExprParseEnv> = Env extends { depth: infer D extends readonly unknown[] }
	? D["length"] extends NestingLimit
		? true
		: false
	: false

/** `(` was skipped (`Ri` follows it, not `SELECT`/`WITH`; `Open`: `PeekToken<M, "stream">` at it): the expression, then `)`. */
type ParseParenExprPlain<Ri extends ParserMonad, Env extends ExprParseEnv, Open> =
	EnvDepthIsAtLimit<Env> extends true
		? SkipFailedExpressionWithEnv<Ri, NestedTooDeepError, Env>
		: ParseOrScalarUntyped<Ri, NestedEnv<Env>> extends [infer Rj extends ParserMonad, infer Ej, infer _EnvJ]
			? Ej extends DbtyperErrorShape
				? SkipFailedExpressionWithEnv<Rj, Ej, Env>
				: PeekToken<Rj> extends infer TokCl
					? SkipToken<Rj> extends infer Rk2 extends ParserMonad
						? TokCl extends TokenKey<")">
							? [Rk2, Ej, Env]
							: TokCl extends TokenKey<",">
								? Ej extends ScalarExprAst
									? ParseRowItemsFrom<Rk2, readonly [Ej], Env, Open>
									: never
								: SkipFailedExpressionWithEnv<Rk2, BracketErrorOr<Open, ExpectedCloseParen>, Env>
						: never
					: never
			: never

/** After a parenthesised group inside redundant parentheses: its postfixes (`::`, `[]`, COLLATE), then the rest of the expression. */
type ContinueAfterGroup<Tokens extends ParserMonad, Group extends ScalarExprAst, Env extends ExprParseEnv> =
	ParsePgCastSuffixTail<Tokens, Group, Env["db"]> extends [infer R1 extends ParserMonad, infer G1]
		? G1 extends ScalarExprAst
			? ParsePostfixArrayIndexTail<R1, G1, Env> extends [
					infer R2 extends ParserMonad,
					infer G2,
					infer Env2 extends ExprParseEnv,
				]
				? G2 extends ScalarExprAst
					? ParseOrAfterOperand<R2, G2, Env2>
					: [R2, G2, Env2]
				: never
			: [R1, G1, Env]
		: never

/**
 * Closes the parentheses that {@link ParseParenCollapsed} opened. `Pending` has one element for each open parenthesis
 * that is not closed yet; `Inner` is the expression of the innermost one; `Open`: `PeekToken<M, "stream">` at the outermost.
 */
type CloseCollapsedParens<
	Tokens extends ParserMonad,
	Inner extends ScalarExprAst,
	Pending extends readonly unknown[],
	Env extends ExprParseEnv,
	Open,
> =
	PeekToken<Tokens> extends TokenKey<")">
		? SkipToken<Tokens> extends infer R1 extends ParserMonad
			? Pending extends readonly [unknown, ...infer Rest]
				? Rest extends readonly []
					? [R1, Inner, Env]
					: PeekToken<R1> extends TokenKey<")">
						? CloseCollapsedParens<R1, Inner, Rest, Env, Open>
						: ContinueAfterGroup<R1, Inner, Env> extends [
									infer R2 extends ParserMonad,
									infer E2,
									infer EnvC extends ExprParseEnv,
							  ]
							? E2 extends DbtyperErrorShape
								? SkipFailedExpressionWithEnv<R2, E2, EnvC>
								: E2 extends ScalarExprAst
									? CloseCollapsedParens<R2, E2, Rest, Env, Open>
									: never
							: never
				: never
			: never
		: SkipFailedExpressionWithEnv<Tokens, BracketErrorOr<Open, ExpectedCloseParen>, Env>

/**
 * `((( expr )))`: the opening parentheses are counted in a loop and the expression is parsed once, so redundant
 * parentheses do not nest in the parser (nesting costs about 10 instantiation levels each; 9 gave TS2589, #174). They
 * still count toward {@link NestingLimit} (LIM-17: `(((((((((a)))))))))` is 5020), and the expression inside is parsed
 * that much deeper. Closing them is a loop too ({@link CloseCollapsedParens}), which also reads what follows a group
 * inside another (`((a) + b)`). The monad is not copied, so there is no way back: every case is handled in the one pass.
 */
type ParseParenCollapsed<
	Tokens extends ParserMonad,
	Opened extends readonly unknown[],
	Env extends ExprParseEnv,
	Open,
> =
	[...DepthOf<Env>, ...Opened]["length"] extends Inc<NestingLimit>
		? SkipFailedExpressionWithEnv<Tokens, NestedTooDeepError, Env>
		: ParseParenCollapsedAt<Tokens, Opened, Env, Open>

type ParseParenCollapsedAt<
	Tokens extends ParserMonad,
	Opened extends readonly unknown[],
	Env extends ExprParseEnv,
	Open,
> =
	PeekToken<Tokens> extends TokenKey<"(">
		? ParseParenCollapsed<SkipToken<Tokens>, [...Opened, 0], Env, Open>
		: PeekToken<Tokens> extends TokenKey<"select" | "with">
			? ParseParenScalarSelect<Tokens, Env["db"], Env["params"], Env["outerScope"]> extends [
					infer Rk extends ParserMonad,
					infer Sub,
				]
				? Sub extends DbtyperErrorShape
					? SkipFailedExpressionWithEnv<Rk, UnclosedOr<Open, Sub>, Env> // ERR-17
					: Sub extends JsqlSelectStatementResult
						? Opened extends readonly [unknown, ...infer Rest]
							? ContinueAfterGroup<Rk, AstScalarSubquery<Sub>, Env> extends [
									infer R2 extends ParserMonad,
									infer E2,
									infer EnvC extends ExprParseEnv,
								]
								? E2 extends DbtyperErrorShape
									? SkipFailedExpressionWithEnv<R2, E2, EnvC>
									: E2 extends ScalarExprAst
										? CloseCollapsedParens<R2, E2, Rest, Env, Open>
										: never
								: never
							: never
						: never
				: never
			: ParseOrScalarUntyped<Tokens, EnvAtDepth<Env, [...DepthOf<Env>, ...Opened]>> extends [
						infer Rj extends ParserMonad,
						infer Ej,
						infer EnvJ extends ExprParseEnv,
				  ]
				? Ej extends DbtyperErrorShape
					? SkipFailedExpressionWithEnv<Rj, Ej, EnvJ>
					: Ej extends ScalarExprAst
						? CloseCollapsedParens<Rj, Ej, Opened, Env, Open>
						: never
				: never

/**
 * LIM-4: a scalar subquery of a SELECT list counts one level of the list's scalar subqueries on the stream while it is
 * read (past 4 the stream ends with 5502); elsewhere the stream is unchanged.
 */
type InList<M extends ParserMonad, Env extends ExprParseEnv, Mode extends "enter list" | "leave list"> = Env extends {
	list: true
}
	? SkipToken<M, Mode> extends infer R extends ParserMonad
		? [R, null]
		: never
	: [M, null]

type TryParenOperandScalarUntyped<Tokens extends ParserMonad, Env extends ExprParseEnv> =
	PeekToken<Tokens> extends TokenKey<"(">
		? SkipToken<Tokens> extends infer Ri extends ParserMonad
			? PeekToken<Ri> extends TokenKey<"select"> | TokenIdent<"with">
				? InList<Ri, Env, "enter list"> extends [infer In extends ParserMonad, unknown]
					? ParseParenScalarSelect<In, Env["db"], Env["params"], Env["outerScope"]> extends [
							infer Rk0 extends ParserMonad,
							infer Sub,
						]
						? InList<Rk0, Env, "leave list"> extends [infer Rk extends ParserMonad, unknown]
							? Sub extends DbtyperErrorShape
								? SkipFailedExpressionWithEnv<Rk, UnclosedOr<PeekToken<Tokens, "stream">, Sub>, Env> // ERR-17
								: Sub extends JsqlSelectStatementResult
									? [Rk, AstScalarSubquery<Sub>, Env]
									: never
							: never
						: never
					: never
				: PeekToken<Ri> extends TokenKey<"(">
					? ParseParenCollapsed<Ri, [0], Env, PeekToken<Tokens, "stream">>
					: ParseParenExprPlain<Ri, Env, PeekToken<Tokens, "stream">>
			: never
		: never

export type TryOperandScalarUntyped<Tokens extends ParserMonad, Env extends ExprParseEnv> =
	PeekToken<Tokens> extends TokenKey<"cast">
		? ParseCastKeywordOperand<Tokens, Env>
		: PeekToken<Tokens> extends TokenKey<"exists">
			? ParseExistsOperand<Tokens, Env>
			: PeekToken<Tokens> extends TokenKey<"case">
				? EnvDepthIsAtLimit<Env> extends true
					? SkipFailedExpressionWithEnv<SkipToken<Tokens>, NestedTooDeepError, Env>
					: ParseCaseAfterCaseKw<SkipToken<Tokens>, NestedEnv<Env>> extends [
								infer Rcase extends ParserMonad,
								infer Case,
								infer _EnvCase extends ExprParseEnv,
						  ]
						? [Rcase, Case, Env]
						: never
				: PeekToken<Tokens> extends TokenKey<"array">
					? SkipToken<Tokens> extends infer RarrKw extends ParserMonad
						? ParseArrayCtorAfterArrayKw<RarrKw, Env> extends [
								infer Rarr extends ParserMonad,
								infer ArrOut,
								infer EnvArr extends ExprParseEnv,
							]
							? ArrOut extends DbtyperErrorShape
								? SkipFailedExpressionWithEnv<Rarr, ArrOut, EnvArr>
								: ArrOut extends ScalarExprAst
									? [Rarr, ArrOut, EnvArr]
									: never
							: never
						: never
					: PeekToken<Tokens> extends TokenKey<"(">
						? TryParenOperandScalarUntyped<Tokens, Env>
						: PeekToken<Tokens> extends TokenKey<"current_timestamp" | "current_date" | "current_time">
							? PeekToken<Tokens> extends TokenKey<infer Word extends string>
								? [SkipToken<Tokens>, AstCall<Word, readonly []>, Env]
								: never
							: PeekToken<Tokens> extends TokenKey<"true">
								? [SkipToken<Tokens>, AstLeaf<"true">, Env]
								: PeekToken<Tokens> extends TokenKey<"false">
									? [SkipToken<Tokens>, AstLeaf<"false">, Env]
									: PeekToken<Tokens> extends TokenKey<"null">
										? [SkipToken<Tokens>, AstLeaf<"sql_null">, Env]
										: PeekToken<Tokens> extends TokenString<infer Str>
											? [
													SkipToken<Tokens>,
													PeekToken<Tokens> extends { blob: true }
														? AstBlob<Str>
														: AstString<Str>,
													Env,
												]
											: PeekToken<Tokens> extends TokenNumber<infer Raw>
												? [SkipToken<Tokens>, AstNumber<Raw>, Env]
												: PeekToken<Tokens> extends TokenParam<infer P>
													? PeekToken<Tokens, "name"> extends infer At // an interface argument is resolved first (#231)
														? [SkipToken<Tokens>, AstParam<P, At>, Env]
														: never
													: PeekToken<Tokens> extends TokenIndexedParam<infer Index>
														? OverParamLimit<ParseNumber<Index>> extends true
															? // #167, #180: `$200`, `?250` are past the most positional parameters a statement may have
																SkipFailedExpressionWithEnv<
																	Tokens,
																	FormatError<
																		Errors["TOO_MANY_PARAMETERS"],
																		[MaxPositionalParams]
																	>,
																	Env
																>
															: PeekToken<Tokens, "name"> extends infer At
																? [
																		SkipToken<Tokens>,
																		AstPositionalParamAt<
																			Dec<ParseNumber<Index>>,
																			At
																		>,
																		Env,
																	]
																: never
														: AsIdent<PeekToken<Tokens>> extends TokenIdent<string>
															? TryColumnOperandScalarUntyped<Tokens, Env>
															: PeekToken<Tokens> extends TokenKey<"row">
																? ParseRowCtor<SkipToken<Tokens>, Env> // JSON-7: `ROW(a, b)`
																: PeekToken<Tokens> extends TokenKey<"[">
																	? BracketNameError<Tokens, Env>
																	: PeekToken<Tokens> extends TokenType<
																				infer _Kind,
																				infer _Value
																		  >
																		? SkipFailedExpressionWithEnv<
																				Tokens,
																				FormatError<
																					Errors["UNEXPECTED_TOKEN"],
																					[TokenText<PeekToken<Tokens>>]
																				>,
																				Env
																			>
																		: never

/** PGT-38: `[name]` where an operand starts: SQLite's quoted name in another chain, else the unexpected `[`. */
type BracketNameError<Tokens extends ParserMonad, Env extends ExprParseEnv> =
	DbDialectOnlyError<Env["db"], "sqlite-bracket-ident"> extends infer E extends DbtyperErrorShape
		? SkipToken<Tokens> extends infer R1 extends ParserMonad // ERR-18 (#393): `▶[name]◀`, else `▶[◀`
			? SkipToken<R1> extends infer R2 extends ParserMonad
				? PeekToken<R2> extends TokenKey<"]">
					? SkipFailedExpressionWithEnv<
							R2,
							ErrorAt<E, PeekToken<Tokens, "place">, PeekToken<R2, "place">>,
							Env
						>
					: SkipFailedExpressionWithEnv<R2, ErrorAt<E, PeekToken<Tokens, "place">>, Env>
				: never
			: never
		: SkipFailedExpressionWithEnv<Tokens, FormatError<Errors["UNEXPECTED_TOKEN"], ["["]>, Env>
