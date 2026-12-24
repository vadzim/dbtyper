import type { CmpOrRowCmp } from "./parse-expression-row.ts"
import type {
	AstExists,
	AstMatch,
	AstQuantified,
	AstUnary,
	ExprParseEnv,
	ScalarCmpOp,
	ScalarExprAst,
} from "./parse-expression-ast.ts"
import type { DbDialectOnlyError, DialectFact } from "../core/dialect.ts"
import type { JsqlSelectStatementResult } from "../core/jsql-shapes.ts"
import type { DbtyperErrorShape, Errors, FormatError } from "../dbtyper-error.ts"
import type { ErrorAt, ParserMonad, PeekToken, SkipToken } from "../lexer/parser-monad.ts"
import type { TokenEot, TokenIdent, TokenKey } from "../lexer/sql-lexer.ts"
import type { ParseParenEnclosedSelect } from "./parse-select-subquery.ts"
import type { SkipFailedExpressionWithEnv, UnclosedOr } from "./skip-statement.ts"
import type {
	TokenToCmpOp,
	ParseInListUntypedAfterInKw,
	ParseBetweenAfterL,
	ParseLikeAfterL,
	ParseNotPostfix,
} from "./parse-expression-predicates.ts"
import type { ParseOrScalarUntyped } from "./parse-expression-bool.ts"
import type { NodeAt } from "./expression-place.ts"
import type { ParseOtherOpScalarUntyped } from "./parse-expression-other-op.ts"
import type { IsAfterPredicate, ParseAfterIsUntyped } from "./parse-expression-is.ts"

/** A comparison operator token (one union test: a chain of seven cost a test per operator, #371). */
type IsRelOp<T> = T extends TokenKey<"=" | "<>" | "!=" | "<=" | ">=" | "<" | ">"> ? true : false

/**
 * Every token {@link ParseAfterAddScalarRelIsInUntyped} reads on: a comparison, a predicate or a regular-expression
 * match. Any other token ends the operand there, after one test (#371: the common end of an expression, `,`, `)`, a
 * clause word, ran through every branch first).
 */
type RelTailToken =
	| TokenKey<
			| "="
			| "<>"
			| "!="
			| "<="
			| ">="
			| "<"
			| ">"
			| "is"
			| "in"
			| "between"
			| "~"
			| "~*"
			| "!~"
			| "!~*"
			| "like"
			| "similar"
			| "ilike"
			| "not"
	  >
	| TokenIdent<"glob" | "regexp" | "match">

type ParseAnyAllSomeAfterOp<Tokens extends ParserMonad, L extends ScalarExprAst, OpToken, Env extends ExprParseEnv> =
	DbDialectOnlyError<Env["db"], "pg-any-all-some"> extends infer OnlyErr extends DbtyperErrorShape
		? SkipFailedExpressionWithEnv<Tokens, ErrorAt<OnlyErr, PeekToken<Tokens, "place">>, Env> // ERR-18 (#393)
		: ParseAnyAllSomeAfterOpPg<Tokens, L, OpToken, Env>

/** `<L> <op> ANY | ALL | SOME (SELECT …)` at `(` (#235: split out of {@link ParseAnyAllSomeAfterOpPg}, nesting depth). */
type AnyAllSomeSubquery<R2 extends ParserMonad, L extends ScalarExprAst, OpToken, Kw, Env extends ExprParseEnv> =
	ParseParenEnclosedSelect<R2, Env["db"], Env["params"], Env["outerScope"]> extends [
		infer R3 extends ParserMonad,
		infer Sub,
	]
		? Sub extends DbtyperErrorShape
			? SkipFailedExpressionWithEnv<R3, Sub, Env>
			: Sub extends JsqlSelectStatementResult
				? TokenToCmpOp<OpToken> extends infer Op extends ScalarCmpOp
					? Kw extends TokenKey<"any">
						? [R3, AstQuantified<"any_op", Op, L, Sub>, Env]
						: Kw extends TokenKey<"all">
							? [R3, AstQuantified<"all_op", Op, L, Sub>, Env]
							: Kw extends TokenKey<"some">
								? [R3, AstQuantified<"some_op", Op, L, Sub>, Env]
								: never
					: SkipFailedExpressionWithEnv<R3, never, Env>
				: never
		: never

/** `<L> <op> ANY | ALL | SOME (<array expression>)` after `(`. */
type AnyAllSomeArray<R2 extends ParserMonad, L extends ScalarExprAst, OpToken, Kw, Env extends ExprParseEnv> =
	ParseOrScalarUntyped<R2, Env> extends [infer R4 extends ParserMonad, infer ArrExpr, infer Env4 extends ExprParseEnv]
		? ArrExpr extends DbtyperErrorShape
			? SkipFailedExpressionWithEnv<R4, ArrExpr, Env4>
			: ArrExpr extends ScalarExprAst
				? PeekToken<R4> extends TokenKey<")">
					? SkipToken<R4> extends infer R5 extends ParserMonad
						? TokenToCmpOp<OpToken> extends infer Op extends ScalarCmpOp
							? Kw extends TokenKey<"any">
								? [R5, AstQuantified<"any_op", Op, L, ArrExpr>, Env4]
								: Kw extends TokenKey<"all">
									? [R5, AstQuantified<"all_op", Op, L, ArrExpr>, Env4]
									: Kw extends TokenKey<"some">
										? [
												R5,
												{
													kind: "some_op"
													op: Op
													left: L
													right: ArrExpr
												},
												Env4,
											]
										: never
							: SkipFailedExpressionWithEnv<R5, never, Env4>
						: never
					: SkipFailedExpressionWithEnv<
							R4,
							FormatError<Errors["EXPECTED_CLOSE_PAREN_AFTER_ANY_ALL_SOME_EXPRESSION"], []>,
							Env4
						>
				: never
		: never

type ParseAnyAllSomeAfterOpPg<Tokens extends ParserMonad, L extends ScalarExprAst, OpToken, Env extends ExprParseEnv> =
	PeekToken<Tokens> extends infer Kw
		? Kw extends TokenKey<"any"> | TokenKey<"all"> | TokenKey<"some">
			? SkipToken<Tokens> extends infer R1 extends ParserMonad
				? PeekToken<R1> extends TokenKey<"(">
					? SkipToken<R1> extends infer R2 extends ParserMonad
						? PeekToken<R2> extends TokenKey<"select">
							? AnyAllSomeSubquery<R2, L, OpToken, Kw, Env>
							: AnyAllSomeArray<R2, L, OpToken, Kw, Env>
						: never
					: SkipFailedExpressionWithEnv<
							R1,
							FormatError<Errors["EXPECTED_OPEN_PAREN_AFTER_ANY_ALL_SOME"], []>,
							Env
						>
				: never
			: never
		: never

/** The predicate after the operand `L` (a comparison, IS, IN, BETWEEN, LIKE …), then any `IS` tests on its result. */
export type ParseAfterAddScalarRelIsInUntyped<
	Tokens extends ParserMonad,
	L extends ScalarExprAst,
	Env extends ExprParseEnv,
> =
	PeekToken<Tokens> extends infer P
		? P extends RelTailToken
			? IsRelOp<P> extends true
				? SkipToken<Tokens> extends infer R2 extends ParserMonad
					? PeekToken<R2> extends TokenKey<"any"> | TokenKey<"all"> | TokenKey<"some">
						? ParseAnyAllSomeAfterOp<R2, L, P, Env> extends [
								infer Rp extends ParserMonad,
								infer Ep,
								infer EnvP extends ExprParseEnv,
							]
							? IsAfterPredicate<Rp, Ep, EnvP>
							: never
						: ParseOtherOpScalarUntyped<R2, Env> extends [
									infer R3 extends ParserMonad,
									infer Rhs,
									infer Env3 extends ExprParseEnv,
							  ]
							? Rhs extends DbtyperErrorShape
								? SkipFailedExpressionWithEnv<R3, Rhs, Env3>
								: TokenToCmpOp<P> extends infer Cop extends ScalarCmpOp
									? CmpOrRowCmp<R3, Cop, L, Rhs, Env3> extends [
											infer Rp extends ParserMonad,
											infer Ep,
											infer EnvP extends ExprParseEnv,
										]
										? PeekToken<Rp> extends TokenKey<"is">
											? IsAfterPredicate<Rp, Ep, EnvP>
											: [Rp, Ep, EnvP]
										: never
									: SkipFailedExpressionWithEnv<R3, never, Env3>
							: never
					: never
				: P extends TokenKey<"is">
					? ParseAfterIsUntyped<SkipToken<Tokens>, L, Env> extends [
							infer Rp extends ParserMonad,
							infer Ep,
							infer EnvP extends ExprParseEnv,
						]
						? PeekToken<Rp> extends TokenKey<"is">
							? IsAfterPredicate<Rp, Ep, EnvP>
							: [Rp, Ep, EnvP]
						: never
					: P extends TokenKey<"in">
						? ParseInListUntypedAfterInKw<Tokens, L, Env> extends [
								infer Rp extends ParserMonad,
								infer Ep,
								infer EnvP extends ExprParseEnv,
							]
							? PeekToken<Rp> extends TokenKey<"is">
								? IsAfterPredicate<Rp, Ep, EnvP>
								: [Rp, Ep, EnvP]
							: never
						: P extends TokenKey<"between">
							? ParseBetweenAfterL<Tokens, L, Env> extends [
									infer Rp extends ParserMonad,
									infer Ep,
									infer EnvP extends ExprParseEnv,
								]
								? PeekToken<Rp> extends TokenKey<"is">
									? IsAfterPredicate<Rp, Ep, EnvP>
									: [Rp, Ep, EnvP]
								: never
							: P extends TokenKey<"~">
								? SkipToken<Tokens> extends infer Rregex extends ParserMonad
									? ParseOtherOpScalarUntyped<Rregex, Env> extends [
											infer Rrp extends ParserMonad,
											infer Pat,
											infer EnvRp extends ExprParseEnv,
										]
										? Pat extends DbtyperErrorShape
											? SkipFailedExpressionWithEnv<Rrp, Pat, EnvRp>
											: IsAfterPredicate<Rrp, AstMatch<"pg_regex_match", L, Pat, false>, EnvRp>
										: never
									: never
								: P extends TokenKey<"~*">
									? SkipToken<Tokens> extends infer Rregexi extends ParserMonad
										? ParseOtherOpScalarUntyped<Rregexi, Env> extends [
												infer Rrpi extends ParserMonad,
												infer Pati,
												infer EnvRpi extends ExprParseEnv,
											]
											? Pati extends DbtyperErrorShape
												? SkipFailedExpressionWithEnv<Rrpi, Pati, EnvRpi>
												: IsAfterPredicate<
														Rrpi,
														AstMatch<"pg_regex_match", L, Pati, true>,
														EnvRpi
													>
											: never
										: never
									: P extends TokenKey<"!~">
										? SkipToken<Tokens> extends infer Rnotregex extends ParserMonad
											? ParseOtherOpScalarUntyped<Rnotregex, Env> extends [
													infer Rrpn extends ParserMonad,
													infer Patn,
													infer EnvRpn extends ExprParseEnv,
												]
												? Patn extends DbtyperErrorShape
													? SkipFailedExpressionWithEnv<Rrpn, Patn, EnvRpn>
													: IsAfterPredicate<
															Rrpn,
															AstUnary<"not", AstMatch<"pg_regex_match", L, Patn, false>>,
															EnvRpn
														>
												: never
											: never
										: P extends TokenKey<"!~*">
											? SkipToken<Tokens> extends infer Rnotregexi extends ParserMonad
												? ParseOtherOpScalarUntyped<Rnotregexi, Env> extends [
														infer Rrpni extends ParserMonad,
														infer Patni,
														infer EnvRpni extends ExprParseEnv,
													]
													? Patni extends DbtyperErrorShape
														? SkipFailedExpressionWithEnv<Rrpni, Patni, EnvRpni>
														: IsAfterPredicate<
																Rrpni,
																AstUnary<
																	"not",
																	AstMatch<"pg_regex_match", L, Patni, true>
																>,
																EnvRpni
															>
													: never
												: never
											: P extends TokenKey<"like" | "similar">
												? ParseLikeAfterL<Tokens, L, false, Env> extends [
														infer Rp extends ParserMonad,
														infer Ep,
														infer EnvP extends ExprParseEnv,
													]
													? PeekToken<Rp> extends TokenKey<"is">
														? IsAfterPredicate<Rp, Ep, EnvP>
														: [Rp, Ep, EnvP]
													: never
												: P extends TokenKey<"ilike">
													? ParseLikeAfterL<Tokens, L, true, Env> extends [
															infer Rp extends ParserMonad,
															infer Ep,
															infer EnvP extends ExprParseEnv,
														]
														? PeekToken<Rp> extends TokenKey<"is">
															? IsAfterPredicate<Rp, Ep, EnvP>
															: [Rp, Ep, EnvP]
														: never
													: P extends TokenKey<"not">
														? Env extends { noPostfixNot: true }
															? [Tokens, L, Env] // `DEFAULT 18 NOT NULL`: NOT belongs to the column constraint
															: ParseNotPostfix<Tokens, L, Env> extends [
																		infer Rp extends ParserMonad,
																		infer Ep,
																		infer EnvP extends ExprParseEnv,
																  ]
																? PeekToken<Rp> extends TokenKey<"is">
																	? IsAfterPredicate<Rp, Ep, EnvP>
																	: [Rp, Ep, EnvP]
																: never
														: P extends TokenIdent<"glob" | "regexp" | "match">
															? DialectFact<Env["db"], "globRegexp"> extends true
																? ParseLikeAfterL<Tokens, L, false, Env> extends [
																		infer Rp extends ParserMonad,
																		infer Ep,
																		infer EnvP extends ExprParseEnv,
																	]
																	? IsAfterPredicate<Rp, Ep, EnvP>
																	: never
																: GlobOtherDialect<Tokens, L, Env>
															: [Tokens, L, Env]
			: [Tokens, L, Env]
		: never

type ParseRelScalarUntyped<Tokens extends ParserMonad, Env extends ExprParseEnv> =
	PeekToken<Tokens> extends TokenKey<"exists">
		? ParseExistsAtRel<Tokens, Env, PeekToken<Tokens, "stream">>
		: ParseRelOperand<Tokens, Env>

type ParseRelOperand<Tokens extends ParserMonad, Env extends ExprParseEnv> =
	ParseOtherOpScalarUntyped<Tokens, Env> extends [
		infer R1 extends ParserMonad,
		infer E1,
		infer Env1 extends ExprParseEnv,
	]
		? E1 extends DbtyperErrorShape
			? SkipFailedExpressionWithEnv<R1, E1, Env1>
			: E1 extends ScalarExprAst
				? ParseAfterAddScalarRelIsInUntyped<R1, E1, Env1>
				: never
		: never

/**
 * LIM-4: `EXISTS (…)` read here, above the arithmetic levels, when only a comparison, a predicate or the end of the
 * condition follows it: each nested EXISTS then costs the instantiation depth of an IN subquery, so an EXISTS chain 8
 * deep fits (TS2589 before, #456). Any other token after it (`::`, `+`, `||`, …) parses it as an operand, from the same
 * cached `ParseExistsOperand`; so does an error.
 */
type ParseExistsAtRel<Tokens extends ParserMonad, Env extends ExprParseEnv, Kept> =
	ParseExistsOperand<Tokens, Env> extends [infer R extends ParserMonad, infer E, infer EnvE extends ExprParseEnv]
		? E extends ScalarExprAst
			? PeekToken<R> extends RelTailToken | ExistsEndToken
				? ParseAfterAddScalarRelIsInUntyped<R, E, EnvE>
				: Kept extends [infer Again extends ParserMonad]
					? ParseRelOperand<Again, Env>
					: never
			: Kept extends [infer Again extends ParserMonad] // an error: as every other operand's
				? ParseRelOperand<Again, Env>
				: never
		: never

/** A token that ends an EXISTS condition: a boolean operator, a bracket, a list, a CASE branch or the statement end. */
type ExistsEndToken = TokenKey<"and" | "or" | ")" | "," | ";" | "then" | "else" | "end" | "when"> | TokenEot

/**
 * EXPR-16, #287: `EXISTS (SELECT …)`, an operand like any other (PostgreSQL's `c_expr`), so a cast, a comparison or an
 * operator may follow it. Called at `EXISTS`.
 */
export type ParseExistsOperand<Tokens extends ParserMonad, Env extends ExprParseEnv> =
	SkipToken<Tokens> extends infer Rex0 extends ParserMonad
		? PeekToken<Rex0> extends TokenKey<"(">
			? SkipToken<Rex0> extends infer Rex1 extends ParserMonad
				? PeekToken<Rex1> extends TokenKey<"select"> | TokenIdent<"with">
					? ParseParenEnclosedSelect<Rex1, Env["db"], Env["params"], Env["outerScope"]> extends [
							infer Rex2 extends ParserMonad,
							infer Sub,
						]
						? Sub extends DbtyperErrorShape
							? SkipFailedExpressionWithEnv<Rex2, UnclosedOr<PeekToken<Rex0, "stream">, Sub>, Env> // ERR-17
							: Sub extends JsqlSelectStatementResult
								? [Rex2, AstExists<Sub>, Env]
								: never
						: never
					: SkipFailedExpressionWithEnv<
							Rex1,
							FormatError<Errors["EXPECTED_SELECT_IN_EXISTS_SUBQUERY"], []>,
							Env
						>
				: never
			: SkipFailedExpressionWithEnv<Rex0, FormatError<Errors["EXPECTED_OPEN_PAREN_AFTER_EXISTS"], []>, Env>
		: never

export type ParseNotScalarUntyped<Tokens extends ParserMonad, Env extends ExprParseEnv> =
	PeekToken<Tokens> extends TokenKey<"not">
		? SkipToken<Tokens> extends infer Rn extends ParserMonad
			? ParseNotScalarUntyped<Rn, Env> extends [
					infer Ru extends ParserMonad,
					infer U,
					infer EnvU extends ExprParseEnv,
				]
				? U extends DbtyperErrorShape
					? SkipFailedExpressionWithEnv<Ru, U, EnvU>
					: U extends ScalarExprAst
						? [Ru, NodeAt<AstUnary<"not", U>, PeekToken<Tokens, "name">>, EnvU] // #385: at `not`
						: never
				: never
			: never
		: ParseRelScalarUntyped<Tokens, Env>

/** PGT-38: `x GLOB p` in a chain without GLOB is SQLite-only (`regexp` stays a name, as before). */
type GlobOtherDialect<Tokens extends ParserMonad, L extends ScalarExprAst, Env extends ExprParseEnv> =
	PeekToken<Tokens> extends TokenIdent<"glob">
		? DbDialectOnlyError<Env["db"], "sqlite-glob"> extends infer E extends DbtyperErrorShape
			? SkipFailedExpressionWithEnv<Tokens, ErrorAt<E, PeekToken<Tokens, "place">>, Env> // ERR-18 (#393)
			: [Tokens, L, Env]
		: [Tokens, L, Env]
