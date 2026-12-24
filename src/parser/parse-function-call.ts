import type { TokenText } from "./error-message-args.ts"
import type { DbtyperErrorShape, Errors, FormatError } from "../dbtyper-error.ts"
import type { ErrorAt, ParserMonad, PeekToken, SkipToken } from "../lexer/parser-monad.ts"
import type { AsIdent, TokenIdent, TokenKey, TokenString } from "../lexer/sql-lexer.ts"
import type { DbDialectOnlyError, DialectFact } from "../core/dialect.ts"
import type { AstCol, AstLeaf, AstString, ExprParseEnv, ScalarExprAst } from "./parse-expression-ast.ts"
import type { ParseOrScalarUntyped } from "./parse-expression-bool.ts"
import type { ParseOtherOpScalarUntyped } from "./parse-expression-other-op.ts"
import type { SkipFailedExpressionWithEnv } from "./skip-statement.ts"
import type { ExpressionErrorAt } from "./expression-place.ts"
import type { ParseWindowOrderByList } from "./parse-window-spec.ts"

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
			? NamedArgError<Env1["db"], Name, Param, E> extends infer Err extends DbtyperErrorShape
				? SkipFailedExpressionWithEnv<SkipToken<R1>, Err, Env1>
				: ParseFunctionArgValue<SkipToken<R1>, Env1, Acc, Name>
			: SkipToken<R1> extends infer R2 extends ParserMonad
				? PeekToken<R2> extends TokenKey<"=">
					? NamedArgError<Env1["db"], Name, Param, E> extends infer Err extends DbtyperErrorShape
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
 * (`namedParams`) and then typed in the order written; anything else is 3640 (1900 in SQLite: in the caller,
 * {@link ParseFunctionArgValue}, where the name's place is at hand).
 */
type NamedArgError<Db, Name extends string, Param extends string, Col> = DialectFact<
	Db,
	"functionCatalog"
>["namedParams"] extends infer P
	? Lowercase<Name> extends keyof P
		? Param extends P[Lowercase<Name>]
			? null
			: UnknownNamedArgError<Name, Param, Col>
		: UnknownNamedArgError<Name, Param, Col>
	: never

/** 3640 placed at the parameter name `Col` (ERR-14 (#393): its place is known when read again with `place-names`). */
type UnknownNamedArgError<Name extends string, Param extends string, Col> = ExpressionErrorAt<
	FormatError<Errors["UNKNOWN_NAMED_ARGUMENT"], [Param, Name]>,
	Col
>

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
							? [E, DbDialectOnlyError<Env1["db"], "pg-named-arg">] extends [
									AstCol<readonly [string], unknown>,
									infer DialectErr extends DbtyperErrorShape,
								]
								? // DSEL-5: 1900 in SQLite; ERR-18 (#393): at the argument's name
									SkipFailedExpressionWithEnv<
										R1,
										ErrorAt<DialectErr, PeekToken<Tokens, "place">>,
										Env1
									>
								: ParseNamedArgValue<R1, E, Env1, Acc, Name>
							: E extends AstCol<readonly ["variadic"], unknown>
								? ParseVariadicArg<R1, Env1, Acc>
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

/** The JSON aggregates (JSON-5): they take `DISTINCT` inside the parentheses. */
type JsonAggregateName = "json_agg" | "jsonb_agg" | "json_object_agg" | "jsonb_object_agg"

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
		? SkipFailedExpressionWithEnv<
				Tokens,
				FormatError<Errors["UNEXPECTED_TOKEN"], [TokenText<PeekToken<Tokens>>]>,
				Env
			>
		: ExtractField<PeekToken<Tokens>> extends infer Field extends string
			? SkipToken<Tokens> extends infer R1 extends ParserMonad
				? PeekToken<R1> extends TokenKey<"from">
					? ParseCallArgsTail<SkipToken<R1>, Env, readonly [AstString<Field>], "from">
					: SkipFailedExpressionWithEnv<
							R1,
							FormatError<Errors["UNEXPECTED_TOKEN"], [TokenText<PeekToken<R1>>]>,
							Env
						> // ERR-14 (#393)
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
