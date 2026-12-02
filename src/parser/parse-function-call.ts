import type {
	AstCall,
	AstFilteredCall,
	AstCol,
	AstLeaf,
	AstString,
	AstWindowCall,
	WindowSpecAst,
} from "./parse-expression-ast.ts"
import type { DbtyperErrorShape, Errors, FormatError } from "../dbtyper-error.ts"
import type { ParserMonad, PeekToken, SkipToken } from "../lexer/parser-monad.ts"
import type { AsIdent, TokenIdent, TokenKey } from "../lexer/sql-lexer.ts"
import type { DbDialectOnlyError, DialectFact } from "../core/dialect.ts"
import type {
	ExprParseEnv,
	ParseOrScalarUntyped,
	ParseOtherOpScalarUntyped,
	ScalarExprAst,
} from "./parse-expression.ts"
import type { SkipFailedExpressionWithEnv } from "./skip-statement.ts"
import type { ParseWindowSpec } from "./parse-window-spec.ts"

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
							: E extends AstCol<readonly ["variadic"], unknown>
								? ParseVariadicArg<R1, Env1, Acc>
								: PeekToken<R1> extends TokenKey<"order"> // JSON-5: `json_agg(x ORDER BY y)`
									? Lowercase<Name> extends JsonAggregateName
										? ParseAggregateOrderBy<SkipToken<R1>, Env1, readonly [...Acc, E]>
										: SkipFailedExpressionWithEnv<
												R1,
												FormatError<
													Errors["EXPECTED_COMMA_OR_CLOSE_PAREN_IN_ARGUMENT_LIST"],
													[]
												>,
												Env1
											>
									: SkipFailedExpressionWithEnv<
											R1,
											FormatError<Errors["EXPECTED_COMMA_OR_CLOSE_PAREN_IN_ARGUMENT_LIST"], []>,
											Env1
										>
				: never
		: never

/**
 * JSON-3: `VARIADIC arr`, the last argument (PostgreSQL reserves the word). It is first read as a column `variadic`
 * followed by something that is no `,` or `)`, so a valid call without it pays nothing (JSON-16); the value after it
 * is marked `variadic: true` on its expression.
 */
type ParseVariadicArg<
	R1 extends ParserMonad,
	Env extends ExprParseEnv,
	Acc extends readonly (ScalarExprAst | { kind: "star" })[],
> =
	ParseOrScalarUntyped<R1, Env> extends [infer R2 extends ParserMonad, infer E, infer Env2 extends ExprParseEnv]
		? E extends DbtyperErrorShape
			? SkipFailedExpressionWithEnv<R2, E, Env2>
			: E extends ScalarExprAst
				? PeekToken<R2> extends TokenKey<")">
					? [SkipToken<R2>, readonly [...Acc, E & { variadic: true }], Env2]
					: SkipFailedExpressionWithEnv<R2, FormatError<Errors["EXPECTED_CLOSE_PAREN"], []>, Env2>
				: never
		: never

/** The JSON aggregates (JSON-5): the ones that take `DISTINCT` and `ORDER BY` inside the parentheses. */
type JsonAggregateName = "json_agg" | "jsonb_agg" | "json_object_agg" | "jsonb_object_agg"

/**
 * JSON-5: `BY <term> [ASC | DESC] [NULLS FIRST | LAST] [, …])` inside a JSON aggregate, after `ORDER`. The terms do not
 * change the result type; they are appended to the arguments, so that an unknown column in them is reported as in
 * any argument. Read only after the argument list went wrong, so a valid call without it pays nothing (JSON-16).
 */
type ParseAggregateOrderBy<
	Tokens extends ParserMonad,
	Env extends ExprParseEnv,
	Acc extends readonly (ScalarExprAst | { kind: "star" })[],
> =
	PeekToken<Tokens> extends TokenKey<"by">
		? ParseAggregateOrderTerm<SkipToken<Tokens>, Env, Acc>
		: SkipFailedExpressionWithEnv<Tokens, FormatError<Errors["EXPECTED_BY_AFTER_ORDER"], []>, Env>

type ParseAggregateOrderTerm<
	Tokens extends ParserMonad,
	Env extends ExprParseEnv,
	Acc extends readonly (ScalarExprAst | { kind: "star" })[],
> =
	ParseOrScalarUntyped<Tokens, Env> extends [infer R1 extends ParserMonad, infer E, infer Env1 extends ExprParseEnv]
		? E extends DbtyperErrorShape
			? SkipFailedExpressionWithEnv<R1, E, Env1>
			: E extends ScalarExprAst
				? PeekToken<R1> extends TokenKey<"asc" | "desc">
					? ParseAggregateOrderNulls<SkipToken<R1>, Env1, readonly [...Acc, E]>
					: ParseAggregateOrderNulls<R1, Env1, readonly [...Acc, E]>
				: never
		: never

/** After a term and its `ASC` / `DESC`: an optional `NULLS FIRST` / `NULLS LAST`, then `,` and the next term, or `)`. */
type ParseAggregateOrderNulls<
	Tokens extends ParserMonad,
	Env extends ExprParseEnv,
	Acc extends readonly (ScalarExprAst | { kind: "star" })[],
> =
	AsIdent<PeekToken<Tokens>> extends TokenIdent<"nulls">
		? SkipToken<Tokens> extends infer R1 extends ParserMonad
			? AsIdent<PeekToken<R1>> extends TokenIdent<"first" | "last">
				? ParseAggregateOrderEnd<SkipToken<R1>, Env, Acc>
				: ParseAggregateOrderEnd<R1, Env, Acc>
			: never
		: ParseAggregateOrderEnd<Tokens, Env, Acc>

type ParseAggregateOrderEnd<
	Tokens extends ParserMonad,
	Env extends ExprParseEnv,
	Acc extends readonly (ScalarExprAst | { kind: "star" })[],
> =
	PeekToken<Tokens> extends TokenKey<")">
		? [SkipToken<Tokens>, Acc, Env]
		: PeekToken<Tokens> extends TokenKey<",">
			? ParseAggregateOrderTerm<SkipToken<Tokens>, Env, Acc>
			: SkipFailedExpressionWithEnv<
					Tokens,
					FormatError<Errors["EXPECTED_COMMA_OR_CLOSE_PAREN_IN_ARGUMENT_LIST"], []>,
					Env
				>

/**
 * The arguments of a call after `(`: the SQL forms `extract(<field> FROM <expr>)` (the field becomes a string
 * argument) and `position(<substring> IN <string>)` (PGT-28, PGT-30), else the plain list.
 */
export type ParseCallArgs<Tokens extends ParserMonad, Parts, Env extends ExprParseEnv> = Parts extends readonly [
	"extract",
]
	? AsIdent<PeekToken<Tokens>> extends TokenIdent<infer Field extends string>
		? SkipToken<Tokens> extends infer R1 extends ParserMonad
			? PeekToken<R1> extends TokenKey<"from">
				? ParseCallArgsTail<SkipToken<R1>, Env, readonly [AstString<Field>], "from">
				: SkipFailedExpressionWithEnv<R1, FormatError<Errors["UNEXPECTED_TOKEN"], ["EXTRACT"]>, Env>
			: never
		: SkipFailedExpressionWithEnv<Tokens, FormatError<Errors["UNEXPECTED_TOKEN"], ["EXTRACT"]>, Env>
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

/** Aggregates that take `DISTINCT` before their arguments (`count(DISTINCT x)`); the result type is the same without it. */
type DistinctAggregateName =
	"count" | "sum" | "avg" | "min" | "max" | "total" | "group_concat" | "string_agg" | "array_agg" | JsonAggregateName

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
> =
	AsIdent<PeekToken<Tokens>> extends TokenIdent<"filter">
		? ParseFilterClause<Tokens, Env> extends [
				infer RF extends ParserMonad,
				infer FErr,
				infer EnvF extends ExprParseEnv,
			]
			? FErr extends DbtyperErrorShape
				? SkipFailedExpressionWithEnv<RF, FErr, EnvF>
				: ParseOverAfterFilter<RF, FnName, Args, EnvF, true>
			: never
		: ParseOverAfterFilter<Tokens, FnName, Args, Env>

type ParseOverAfterFilter<
	Tokens extends ParserMonad,
	FnName extends string,
	Args extends readonly (ScalarExprAst | { kind: "star" })[],
	Env extends ExprParseEnv,
	Filtered extends boolean = false,
> =
	PeekToken<Tokens> extends TokenKey<"over">
		? SkipToken<Tokens> extends infer R1 extends ParserMonad
			? PeekToken<R1> extends TokenKey<"(">
				? ParseWindowSpec<SkipToken<R1>, Env> extends [
						infer R2 extends ParserMonad,
						infer Spec,
						infer Env2 extends ExprParseEnv,
					]
					? Spec extends WindowSpecAst
						? [R2, AstWindowCall<FnName, Args, Spec>, Env2]
						: [R2, Spec, Env2]
					: never
				: PeekToken<R1> extends TokenIdent<infer W extends string>
					? // FN-31: `OVER w` uses the named window `w` as it is (checked when the SELECT's WINDOW clause is read)
						[
							SkipToken<R1>,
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
							Env,
						]
					: SkipFailedExpressionWithEnv<R1, FormatError<Errors["EXPECTED_OPEN_PAREN_AFTER_OVER"], []>, Env>
			: never
		: [Tokens, Filtered extends true ? AstFilteredCall<FnName, Args> : AstCall<FnName, Args>, Env]

/**
 * SQLT-51: `FILTER (WHERE <expr>)` after an aggregate call. Returns `[rest, error or null, env]`. The condition is parsed; the call is marked filtered (it stays nullable under GROUP BY, CORE-30).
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
								? [SkipToken<R3>, null, Env3]
								: [R3, FormatError<Errors["EXPECTED_CLOSE_PAREN"], []>, Env3]
						: never
					: [R2, FormatError<Errors["UNEXPECTED_TOKEN"], ["FILTER"]>, Env]
				: never
			: [R1, FormatError<Errors["EXPECTED_OPEN_PAREN_AFTER_OVER"], []>, Env]
		: never
