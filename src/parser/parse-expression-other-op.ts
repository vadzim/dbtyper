import type { AstCustomOp, ExprParseEnv, ScalarExprAst } from "./parse-expression-ast.ts"
import type { DbtyperErrorShape, Errors, FormatError } from "../dbtyper-error.ts"
import type { ParserMonad, PeekToken, SkipToken } from "../lexer/parser-monad.ts"
import type { TokenIdent, TokenKey } from "../lexer/sql-lexer.ts"
import type { SkipFailedExpressionWithEnv } from "./skip-statement.ts"
import type { ParseAddScalarUntyped } from "./parse-expression-predicates.ts"
import type { FinishChain, PushChainOperand } from "./parse-expression-chain.ts"
import type { ParseArithTailAfterFirstScalarUntyped } from "./parse-expression-arith.ts"

type IsCustomOperatorString<S extends string> = S extends ""
	? false
	: S extends `${infer C}${infer Rest}`
		? C extends "+" | "-" | "*" | "/" | "<" | ">" | "=" | "~" | "!" | "@" | "#" | "%" | "^" | "&" | "|" | "`" | "?"
			? Rest extends ""
				? true
				: IsCustomOperatorString<Rest>
			: false
		: false

type IsOtherOp<T> =
	T extends TokenKey<infer K extends string>
		? IsCustomOperatorString<K> extends true
			? K extends
					| "+"
					| "-"
					| "*"
					| "/"
					| "%"
					| "^"
					| "="
					| "<>"
					| "!="
					| "<="
					| ">="
					| "<"
					| ">"
					| "~"
					| "~*"
					| "!~"
					| "!~*"
					| "=>" // #251: named notation `name => value`, no operator (parse-function-call.ts)
				? false
				: true
			: false
		: false

/** `<Acc> OPERATOR(op) <rhs>` after the word `OPERATOR` (#235: split out of {@link ParseOtherOpLoop}, nesting depth). */
type ParseOperatorCall<R1 extends ParserMonad, Acc extends ScalarExprAst, Env extends ExprParseEnv> =
	PeekToken<R1> extends TokenKey<"(">
		? SkipToken<R1> extends infer R2 extends ParserMonad
			? PeekToken<R2> extends TokenKey<infer Op>
				? SkipToken<R2> extends infer R3 extends ParserMonad
					? PeekToken<R3> extends TokenKey<")">
						? SkipToken<R3> extends infer R4 extends ParserMonad
							? ParseAddScalarUntyped<R4, Env> extends [
									infer R5 extends ParserMonad,
									infer Rhs,
									infer Env5 extends ExprParseEnv,
								]
								? Rhs extends DbtyperErrorShape
									? SkipFailedExpressionWithEnv<R5, Rhs, Env5>
									: Rhs extends ScalarExprAst
										? ParseOtherOpLoop<
												R5,
												{
													kind: "custom_op"
													op: Op
													left: Acc
													right: Rhs
												},
												Env5
											>
										: never
								: never
							: never
						: SkipFailedExpressionWithEnv<
								R3,
								FormatError<Errors["EXPECTED_CLOSE_PAREN_AFTER_OPERATOR_OPEN_PAREN"], []>,
								Env
							>
					: never
				: SkipFailedExpressionWithEnv<
						R2,
						FormatError<Errors["EXPECTED_OPERATOR_AFTER_OPERATOR_OPEN_PAREN"], []>,
						Env
					>
			: never
		: SkipFailedExpressionWithEnv<R1, FormatError<Errors["EXPECTED_OPEN_PAREN_AFTER_OPERATOR"], []>, Env>

type ParseOtherOpLoop<Tokens extends ParserMonad, Acc extends ScalarExprAst, Env extends ExprParseEnv> =
	PeekToken<Tokens> extends TokenKey<"||">
		? ParseConcatRunScalarUntyped<Tokens, [Acc], [], Env>
		: PeekToken<Tokens> extends infer P
			? IsOtherOp<P> extends true
				? SkipToken<Tokens> extends infer R1 extends ParserMonad
					? P extends TokenKey<infer Op>
						? ParseAddScalarUntyped<R1, Env> extends [
								infer R2 extends ParserMonad,
								infer Rhs,
								infer Env2 extends ExprParseEnv,
							]
							? Rhs extends DbtyperErrorShape
								? SkipFailedExpressionWithEnv<R2, Rhs, Env2>
								: Rhs extends ScalarExprAst
									? PeekToken<R1, "name"> extends infer At // an interface argument is resolved first (#231)
										? ParseOtherOpLoop<R2, AstCustomOp<Op, Acc, Rhs, At>, Env2>
										: never
									: never
							: never
						: never
					: never
				: PeekToken<Tokens> extends TokenIdent<"operator">
					? ParseOperatorCall<SkipToken<Tokens>, Acc, Env>
					: [Tokens, Acc, Env]
			: [Tokens, Acc, Env]

/** A run of `||`, collected as a chain (parse-expression-chain.ts). */
type ParseConcatRunScalarUntyped<
	Tokens extends ParserMonad,
	Items extends readonly unknown[],
	Done extends readonly unknown[],
	Env extends ExprParseEnv,
> =
	PeekToken<Tokens> extends TokenKey<"||">
		? SkipToken<Tokens> extends infer R1 extends ParserMonad
			? ParseAddScalarUntyped<R1, Env> extends [
					infer R2 extends ParserMonad,
					infer Rhs,
					infer Env2 extends ExprParseEnv,
				]
				? Rhs extends DbtyperErrorShape
					? SkipFailedExpressionWithEnv<R2, Rhs, Env2>
					: Rhs extends ScalarExprAst
						? PushChainOperand<"concat", Items, Done, Rhs> extends [
								infer I2 extends readonly unknown[],
								infer D2 extends readonly unknown[],
							]
							? ParseConcatRunScalarUntyped<R2, I2, D2, Env2>
							: never
						: never
				: never
			: never
		: FinishChain<"concat", Items, Done> extends infer N extends ScalarExprAst
			? ParseOtherOpLoop<Tokens, N, Env>
			: never

/** The operators above `AND` after an operand that is already parsed: `^ * / % + -`, then `||` and custom operators. */
export type ParseOtherOpAfterOperand<Tokens extends ParserMonad, Acc extends ScalarExprAst, Env extends ExprParseEnv> =
	ParseArithTailAfterFirstScalarUntyped<Tokens, Acc, Env> extends [
		infer R1 extends ParserMonad,
		infer E1,
		infer Env1 extends ExprParseEnv,
	]
		? E1 extends DbtyperErrorShape
			? [R1, E1, Env1]
			: E1 extends ScalarExprAst
				? ParseOtherOpLoop<R1, E1, Env1>
				: never
		: never

export type ParseOtherOpScalarUntyped<Tokens extends ParserMonad, Env extends ExprParseEnv> =
	ParseAddScalarUntyped<Tokens, Env> extends [infer R0 extends ParserMonad, infer E0, infer Env0 extends ExprParseEnv]
		? E0 extends DbtyperErrorShape
			? SkipFailedExpressionWithEnv<R0, E0, Env0>
			: E0 extends ScalarExprAst
				? ParseOtherOpLoop<R0, E0, Env0>
				: never
		: never
