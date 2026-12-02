import type { AstCall, AstCol, AstLeaf, AstString, AstWindowCall, WindowSpecAst } from "./parse-expression-ast.ts"
import type { DbtyperErrorShape, Errors, FormatError } from "../dbtyper-error.ts"
import type { ParserMonad, PeekToken, SkipToken } from "../lexer/parser-monad.ts"
import type { AsIdent, TokenIdent, TokenKey, TokenString } from "../lexer/sql-lexer.ts"
import type { DbDialectOnlyError, DialectFact } from "../core/dialect.ts"
import type {
	ExprParseEnv,
	ParseOrScalarUntyped,
	ParseOtherOpScalarUntyped,
	ScalarExprAst,
} from "./parse-expression.ts"
import type { SkipFailedExpressionWithEnv } from "./skip-statement.ts"
import type { ParseWindowOrderByList, ParseWindowSpec } from "./parse-window-spec.ts"

type ParseFunctionArgsAccum<
	Tokens extends ParserMonad,
	Env extends ExprParseEnv,
	Acc extends readonly (ScalarExprAst | { kind: "star" })[],
	Name extends string,
> =
	PeekToken<Tokens> extends TokenKey<")">
		? [SkipToken<Tokens>, Acc, Env]
		: ParseFunctionArgValue<Tokens, Env, Acc, Name>

/**
 * #251: `name => value` / `name := value`: the name was read as a column (`E`) and `R1` is at `=>` or `:`. The
 * expression parser stops before both (`=>` is no operator), so no two-token lookahead is needed. The value is
 * parsed as the argument, typed in the order written.
 */
type ParseNamedArgValue<
	R1 extends ParserMonad,
	E extends ScalarExprAst,
	Env1 extends ExprParseEnv,
	Acc extends readonly (ScalarExprAst | { kind: "star" })[],
	Name extends string,
> =
	E extends AstCol<readonly [infer Param extends string], unknown>
		? PeekToken<R1> extends TokenKey<"=>">
			? NamedArgError<Env1["db"], Name, Param> extends infer Err extends DbtyperErrorShape
				? SkipFailedExpressionWithEnv<SkipToken<R1>, Err, Env1>
				: ParseFunctionArgValue<SkipToken<R1>, Env1, Acc, Name>
			: SkipToken<R1> extends infer R2 extends ParserMonad
				? PeekToken<R2> extends TokenKey<"=">
					? NamedArgError<Env1["db"], Name, Param> extends infer Err extends DbtyperErrorShape
						? SkipFailedExpressionWithEnv<SkipToken<R2>, Err, Env1>
						: ParseFunctionArgValue<SkipToken<R2>, Env1, Acc, Name>
					: SkipFailedExpressionWithEnv<
							R2,
							FormatError<Errors["EXPECTED_COMMA_OR_CLOSE_PAREN_IN_ARGUMENT_LIST"], []>,
							Env1
						>
				: never
		: SkipFailedExpressionWithEnv<
				R1,
				FormatError<Errors["EXPECTED_COMMA_OR_CLOSE_PAREN_IN_ARGUMENT_LIST"], []>,
				Env1
			>

/**
 * #251: a named argument (`name => value`) is accepted for the parameter names of the dialect's catalog
 * (`namedParams`) and then typed in the order written; anything else is 3640, and 1900 in SQLite (DSEL-5).
 */
type NamedArgError<Db, Name extends string, Param extends string> =
	DbDialectOnlyError<Db, "pg-named-arg"> extends infer E extends DbtyperErrorShape
		? E
		: DialectFact<Db, "functionCatalog">["namedParams"] extends infer P
			? Lowercase<Name> extends keyof P
				? Param extends P[Lowercase<Name>]
					? null
					: FormatError<Errors["UNKNOWN_NAMED_ARGUMENT"], [Param, Name]>
				: FormatError<Errors["UNKNOWN_NAMED_ARGUMENT"], [Param, Name]>
			: never

/** One argument and what follows it: `,` (or `FROM` / `FOR` of the SQL forms) and the next, or `)`. */
type ParseFunctionArgValue<
	Tokens extends ParserMonad,
	Env extends ExprParseEnv,
	Acc extends readonly (ScalarExprAst | { kind: "star" })[],
	Name extends string,
> =
	ParseOrScalarUntyped<Tokens, Env> extends [infer R1 extends ParserMonad, infer E, infer Env1 extends ExprParseEnv]
		? E extends DbtyperErrorShape
			? SkipFailedExpressionWithEnv<R1, E, Env1>
			: E extends ScalarExprAst
				? PeekToken<R1> extends TokenKey<")">
					? [SkipToken<R1>, readonly [...Acc, E], Env1]
					: PeekToken<R1> extends
								TokenKey<"," | "from" | "for"> | TokenIdent<"for"> // `substring(s from 1 for 2)`, `trim(x from y)`
						? ParseFunctionArgsAccum<SkipToken<R1>, Env1, readonly [...Acc, E], Name>
						: PeekToken<R1> extends TokenKey<"=>" | ":">
							? ParseNamedArgValue<R1, E, Env1, Acc, Name>
							: PeekToken<R1> extends TokenKey<"order">
								? ParseAggregateOrderBy<SkipToken<R1>, Env1, readonly [...Acc, E]>
								: SkipFailedExpressionWithEnv<
										R1,
										FormatError<Errors["EXPECTED_COMMA_OR_CLOSE_PAREN_IN_ARGUMENT_LIST"], []>,
										Env1
									>
				: never
		: never

/**
 * FN-54: `ORDER BY <terms>` that ends the arguments of an aggregate call (at `BY`'s predecessor skipped: `Tokens` is
 * after `ORDER`), then `)`. Returns the arguments with a fourth element, the call's tail facts (`{ order }`; see
 * {@link CallTail}); the terms are resolved with the call (resolve-function.ts), as the call's name is not known to the
 * parser. A later tail part (WITHIN GROUP, PGT-51) is one more field there.
 */
type ParseAggregateOrderBy<
	Tokens extends ParserMonad,
	Env extends ExprParseEnv,
	Args extends readonly (ScalarExprAst | { kind: "star" })[],
> =
	PeekToken<Tokens> extends TokenKey<"by">
		? ParseWindowOrderByList<SkipToken<Tokens>, Env> extends [
				infer R1 extends ParserMonad,
				infer Terms,
				infer Env1 extends ExprParseEnv,
			]
			? Terms extends DbtyperErrorShape
				? SkipFailedExpressionWithEnv<R1, Terms, Env1>
				: PeekToken<R1> extends TokenKey<")">
					? [SkipToken<R1>, Args, Env1, { order: Terms }]
					: SkipFailedExpressionWithEnv<
							R1,
							FormatError<Errors["EXPECTED_COMMA_OR_CLOSE_PAREN_IN_ARGUMENT_LIST"], []>,
							Env1
						>
			: never
		: SkipFailedExpressionWithEnv<Tokens, FormatError<Errors["EXPECTED_BY_AFTER_ORDER"], []>, Env>

/**
 * What follows a call's arguments and belongs to the call, collected as fields of one object so a new part is one
 * more field: `order` (FN-54, from the arguments), `within` (PGT-51), `filter` (FN-55). `{}` when there is none.
 */
export type CallTail = { order?: unknown; within?: unknown; filter?: unknown }

/**
 * The arguments of a call after `(`: the SQL forms `extract(<field> FROM <expr>)` (the field becomes a string
 * argument) and `position(<substring> IN <string>)` (PGT-28, PGT-30), else the plain list.
 */
export type ParseCallArgs<Tokens extends ParserMonad, Parts, Env extends ExprParseEnv> = Parts extends readonly [
	"extract",
]
	? [ExtractField<PeekToken<Tokens>>] extends [never]
		? SkipFailedExpressionWithEnv<Tokens, FormatError<Errors["UNEXPECTED_TOKEN"], ["EXTRACT"]>, Env>
		: ExtractField<PeekToken<Tokens>> extends infer Field extends string
			? SkipToken<Tokens> extends infer R1 extends ParserMonad
				? PeekToken<R1> extends TokenKey<"from">
					? ParseCallArgsTail<SkipToken<R1>, Env, readonly [AstString<Field>], "from">
					: SkipFailedExpressionWithEnv<R1, FormatError<Errors["UNEXPECTED_TOKEN"], ["EXTRACT"]>, Env>
				: never
			: never
	: Parts extends readonly ["position"]
		? ParseOtherOpScalarUntyped<Tokens, Env> extends [
				infer R1 extends ParserMonad,
				infer First,
				infer Env1 extends ExprParseEnv,
			]
			? First extends DbtyperErrorShape
				? SkipFailedExpressionWithEnv<R1, First, Env1>
				: First extends ScalarExprAst
					? PeekToken<R1> extends TokenKey<"in">
						? ParseCallArgsTail<SkipToken<R1>, Env1, readonly [First], "in">
						: PeekToken<R1> extends TokenKey<",">
							? ParseFunctionArgsAccum<SkipToken<R1>, Env1, readonly [First], "position">
							: SkipFailedExpressionWithEnv<
									R1,
									FormatError<Errors["EXPECTED_COMMA_OR_CLOSE_PAREN_IN_ARGUMENT_LIST"], []>,
									Env1
								>
					: never
			: never
		: Parts extends readonly ["trim"]
			? PeekToken<Tokens> extends TokenIdent<"both" | "leading" | "trailing"> // `trim(both 'x' from s)`
				? ParseFunctionArgs<SkipToken<Tokens>, Env, "trim">
				: ParseFunctionArgs<Tokens, Env, "trim">
			: Parts extends readonly [infer Name extends string]
				? Lowercase<Name> extends DistinctAggregateName
					? ParseAggregateArgs<Tokens, Env, Name>
					: ParseFunctionArgs<Tokens, Env, Name>
				: ParseFunctionArgs<Tokens, Env, "">

/** PGT-30: the field of `extract(<field> FROM …)`: a keyword or a string literal (`'year'`); `never` for any other token. */
type ExtractField<T> =
	AsIdent<T> extends TokenIdent<infer Field extends string> ? Field : T extends TokenString<infer Str> ? Str : never

/** Aggregates that take `DISTINCT` before their arguments (`count(DISTINCT x)`); the result type is the same without it. */
type DistinctAggregateName =
	"count" | "sum" | "avg" | "min" | "max" | "total" | "group_concat" | "string_agg" | "array_agg"

/** `[DISTINCT] args)` of an aggregate; `DISTINCT *` is not SQL. */
type ParseAggregateArgs<Tokens extends ParserMonad, Env extends ExprParseEnv, Name extends string> =
	PeekToken<Tokens> extends TokenKey<"distinct">
		? SkipToken<Tokens> extends infer R1 extends ParserMonad
			? PeekToken<R1> extends TokenKey<"*">
				? SkipFailedExpressionWithEnv<R1, FormatError<Errors["UNEXPECTED_TOKEN"], ["DISTINCT *"]>, Env>
				: ParseFunctionArgs<R1, Env, Name>
			: never
		: ParseFunctionArgs<Tokens, Env, Name>

/** One more expression and the closing `)` of a `FROM` / `IN` call form. */
type ParseCallArgsTail<
	Tokens extends ParserMonad,
	Env extends ExprParseEnv,
	Acc extends readonly ScalarExprAst[],
	_Kw extends string,
> =
	ParseOrScalarUntyped<Tokens, Env> extends [infer R1 extends ParserMonad, infer E, infer Env1 extends ExprParseEnv]
		? E extends DbtyperErrorShape
			? SkipFailedExpressionWithEnv<R1, E, Env1>
			: E extends ScalarExprAst
				? PeekToken<R1> extends TokenKey<")">
					? [SkipToken<R1>, readonly [...Acc, E], Env1]
					: SkipFailedExpressionWithEnv<
							R1,
							FormatError<Errors["EXPECTED_COMMA_OR_CLOSE_PAREN_IN_ARGUMENT_LIST"], []>,
							Env1
						>
				: never
		: never

type ParseFunctionArgs<Tokens extends ParserMonad, Env extends ExprParseEnv, Name extends string> =
	PeekToken<Tokens> extends TokenKey<"*">
		? SkipToken<Tokens> extends infer R1 extends ParserMonad
			? PeekToken<R1> extends TokenKey<")">
				? [SkipToken<R1>, readonly [AstLeaf<"star">], Env]
				: SkipFailedExpressionWithEnv<R1, FormatError<Errors["EXPECTED_CLOSE_PAREN_AFTER_STAR"], []>, Env>
			: never
		: PeekToken<Tokens> extends TokenKey<")">
			? [SkipToken<Tokens>, readonly [], Env]
			: ParseFunctionArgsAccum<Tokens, Env, readonly [], Name>

export type ParseOptionalOverClause<
	Tokens extends ParserMonad,
	FnName extends string,
	Args extends readonly (ScalarExprAst | { kind: "star" })[],
	Env extends ExprParseEnv,
	Tail extends CallTail = {},
> =
	AsIdent<PeekToken<Tokens>> extends TokenIdent<"within">
		? ParseWithinGroup<Tokens, Env> extends [
				infer RW extends ParserMonad,
				infer Terms,
				infer EnvW extends ExprParseEnv,
			]
			? Terms extends DbtyperErrorShape
				? SkipFailedExpressionWithEnv<RW, Terms, EnvW>
				: ParseFilterThenOver<RW, FnName, Args, EnvW, Tail & { within: Terms }>
			: never
		: ParseFilterThenOver<Tokens, FnName, Args, Env, Tail>

/**
 * PGT-51: `WITHIN GROUP (ORDER BY <terms>)` after an ordered-set aggregate's arguments (`Tokens` is at `WITHIN`).
 * Returns `[rest, terms or error, env]`; the call is checked with its terms (resolve-function.ts). PostgreSQL only.
 */
type ParseWithinGroup<Tokens extends ParserMonad, Env extends ExprParseEnv> =
	DbDialectOnlyError<Env["db"], "pg-within-group"> extends infer OnlyErr extends DbtyperErrorShape
		? [SkipToken<Tokens>, OnlyErr, Env]
		: SkipToken<Tokens> extends infer R1 extends ParserMonad
			? PeekToken<R1> extends TokenKey<"group">
				? SkipToken<R1> extends infer R2 extends ParserMonad
					? PeekToken<R2> extends TokenKey<"(">
						? SkipToken<R2> extends infer R3 extends ParserMonad
							? PeekToken<R3> extends TokenKey<"order">
								? SkipToken<R3> extends infer R4 extends ParserMonad
									? PeekToken<R4> extends TokenKey<"by">
										? ParseWindowOrderByList<SkipToken<R4>, Env> extends [
												infer R5 extends ParserMonad,
												infer Terms,
												infer Env5 extends ExprParseEnv,
											]
											? Terms extends DbtyperErrorShape
												? [R5, Terms, Env5]
												: PeekToken<R5> extends TokenKey<")">
													? [SkipToken<R5>, Terms, Env5]
													: [R5, FormatError<Errors["EXPECTED_CLOSE_PAREN"], []>, Env5]
											: never
										: [R4, FormatError<Errors["EXPECTED_BY_AFTER_ORDER"], []>, Env]
									: never
								: [R3, FormatError<Errors["UNEXPECTED_TOKEN"], ["WITHIN GROUP"]>, Env]
							: never
						: [R2, FormatError<Errors["UNEXPECTED_TOKEN"], ["WITHIN GROUP"]>, Env]
					: never
				: [R1, FormatError<Errors["UNEXPECTED_TOKEN"], ["WITHIN GROUP"]>, Env]
			: never

type ParseFilterThenOver<
	Tokens extends ParserMonad,
	FnName extends string,
	Args extends readonly (ScalarExprAst | { kind: "star" })[],
	Env extends ExprParseEnv,
	Tail extends CallTail,
> =
	AsIdent<PeekToken<Tokens>> extends TokenIdent<"filter">
		? ParseFilterClause<Tokens, Env> extends [
				infer RF extends ParserMonad,
				infer Cond,
				infer EnvF extends ExprParseEnv,
			]
			? Cond extends DbtyperErrorShape
				? SkipFailedExpressionWithEnv<RF, Cond, EnvF>
				: ParseOverAfterFilter<RF, FnName, Args, EnvF, Tail & { filter: Cond }>
			: never
		: ParseOverAfterFilter<Tokens, FnName, Args, Env, Tail>

/** The call node: with its tail fields (an intersection only when there are some, so plain calls keep their shape). */
type CallNode<Node, Tail> = keyof Tail extends never ? Node : Node & Tail

type ParseOverAfterFilter<
	Tokens extends ParserMonad,
	FnName extends string,
	Args extends readonly (ScalarExprAst | { kind: "star" })[],
	Env extends ExprParseEnv,
	Tail extends CallTail,
> =
	PeekToken<Tokens> extends TokenKey<"over">
		? SkipToken<Tokens> extends infer R1 extends ParserMonad
			? "order" extends keyof Tail
				? SkipFailedExpressionWithEnv<R1, FormatError<Errors["AGGREGATE_ORDER_BY_IN_WINDOW_CALL"], []>, Env> // FN-54
				: "within" extends keyof Tail
					? SkipFailedExpressionWithEnv<
							R1,
							FormatError<Errors["ORDERED_SET_AGGREGATE_NEEDS_WITHIN_GROUP"], [FnName]>,
							Env
						> // PGT-51: WITHIN GROUP with OVER
					: PeekToken<R1> extends TokenKey<"(">
						? ParseWindowSpec<SkipToken<R1>, Env> extends [
								infer R2 extends ParserMonad,
								infer Spec,
								infer Env2 extends ExprParseEnv,
							]
							? Spec extends WindowSpecAst
								? [R2, CallNode<AstWindowCall<FnName, Args, Spec>, Tail>, Env2]
								: [R2, Spec, Env2]
							: never
						: PeekToken<R1> extends TokenIdent<infer W extends string>
							? // FN-31: `OVER w` uses the named window `w` as it is (checked when the SELECT's WINDOW clause is read)
								[
									SkipToken<R1>,
									CallNode<
										{
											kind: "window_function"
											name: FnName
											args: Args
											over: {
												ref: W
												bare: true
												partition_by: readonly []
												order_by: readonly []
												frame: null
											}
										},
										Tail
									>,
									Env,
								]
							: SkipFailedExpressionWithEnv<
									R1,
									FormatError<Errors["EXPECTED_OPEN_PAREN_AFTER_OVER"], []>,
									Env
								>
			: never
		: [Tokens, CallNode<AstCall<FnName, Args>, Tail>, Env]

/**
 * SQLT-51, FN-55: `FILTER (WHERE <expr>)` after an aggregate call. Returns `[rest, condition AST or error, env]`; the condition is checked with the call (resolve-function.ts) and does not change the result type.
 */
type ParseFilterClause<Tokens extends ParserMonad, Env extends ExprParseEnv> =
	SkipToken<Tokens> extends infer R1 extends ParserMonad
		? PeekToken<R1> extends TokenKey<"(">
			? SkipToken<R1> extends infer R2 extends ParserMonad
				? PeekToken<R2> extends TokenKey<"where">
					? ParseOrScalarUntyped<SkipToken<R2>, Env> extends [
							infer R3 extends ParserMonad,
							infer Cond,
							infer Env3 extends ExprParseEnv,
						]
						? Cond extends DbtyperErrorShape
							? [R3, Cond, Env3]
							: PeekToken<R3> extends TokenKey<")">
								? [SkipToken<R3>, Cond, Env3]
								: [R3, FormatError<Errors["EXPECTED_CLOSE_PAREN"], []>, Env3]
						: never
					: [R2, FormatError<Errors["UNEXPECTED_TOKEN"], ["FILTER"]>, Env]
				: never
			: [R1, FormatError<Errors["EXPECTED_OPEN_PAREN_AFTER_OVER"], []>, Env]
		: never
