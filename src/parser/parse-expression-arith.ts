import type {
	AstBinary,
	AstCast,
	AstCol,
	AstCustomOp,
	AstString,
	AstUnary,
	ExprParseEnv,
	ScalarExprAst,
	ScalarIdentParts,
} from "./parse-expression-ast.ts"
import type { DbtyperErrorShape, Errors, FormatError } from "../dbtyper-error.ts"
import type { ParserMonad, PeekToken, SkipToken } from "../lexer/parser-monad.ts"
import type { TokenKey, TokenString } from "../lexer/sql-lexer.ts"
import type { MaximalIdentChain, NamePos } from "./parse-ident-chain.ts"
import type { SkipFailedExpressionWithEnv } from "./skip-statement.ts"
import type { ParsePgCastSuffixTail } from "./parse-expression-cast.ts"
import type { FinishChain, PushChainOperand } from "./parse-expression-chain.ts"
import type { ScalarAstNonNumericForMulHead, ParseCallAfterName } from "./parse-expression-primary.ts"
import type { ParsePostfixArrayIndexTail, PostfixWordToken } from "./parse-expression-postfix.ts"
import type { TryOperandScalarUntyped } from "./parse-expression-paren.ts"
import type { NodeAt } from "./expression-place.ts"
import type { DivisionNode, IsZeroNullDivisor, ZeroNullBinary } from "./zero-divisor.ts"

/** PGT-30: type names that start a typed literal (`interval '1 day'`, `date '2020-01-01'`). */
export type TypedLiteralName = "interval" | "date" | "timestamp" | "timestamptz" | "time"

type TypedLiteralCast<TypeName extends string, Lit extends string> = AstCast<
	"pg_cast",
	AstString<Lit>,
	readonly [TypeName]
>

/** After a typed literal: the cast, and the arithmetic that follows it. */
export type TypedLiteralTail<
	Tokens extends ParserMonad,
	TypeName extends string,
	Lit extends string,
	Env extends ExprParseEnv,
> =
	PeekToken<Tokens> extends ArithOpToken
		? ParseArithTailAfterFirstScalarUntyped<Tokens, TypedLiteralCast<TypeName, Lit>, Env>
		: PeekToken<Tokens> extends PostfixWordToken // #250, #281: `timestamp '…' at time zone 'utc'`, `… collate "C"`
			? ParsePostfixArrayIndexTail<Tokens, TypedLiteralCast<TypeName, Lit>, Env> extends [
					infer R1 extends ParserMonad,
					infer A1,
					infer Env1 extends ExprParseEnv,
				]
				? [A1, PeekToken<R1>] extends [ScalarExprAst, ArithOpToken]
					? ParseArithTailAfterFirstScalarUntyped<R1, A1 & ScalarExprAst, Env1>
					: [R1, A1, Env1]
				: never
			: [Tokens, TypedLiteralCast<TypeName, Lit>, Env]

/** EXPR-2, EXPR-5, EXPR-6: a column reference or a function call as a right operand or unary-minus operand. */
export type TryColumnOperandScalarUntyped<Tokens extends ParserMonad, Env extends ExprParseEnv> = Env["db"] extends {
	viewFrom: string
}
	? ColumnOperandAt<Tokens, Env, NamePos<Env["db"], PeekToken<Tokens>>>
	: ColumnOperandAt<Tokens, Env, null>

/** `Pos`: the name's place in a SQLite view's text (`NamePos`), else `null`: the same node as before #426. */
type ColumnOperandAt<Tokens extends ParserMonad, Env extends ExprParseEnv, Pos> =
	MaximalIdentChain<Tokens> extends [infer Rm extends ParserMonad, infer Parts, infer W extends string, infer NameAt]
		? Parts extends ScalarIdentParts
			? PeekToken<Rm> extends TokenKey<"(">
				? ParseCallAfterName<Rm, Parts, Env, false, NameAt>
				: PeekToken<Rm> extends TokenString<infer Lit extends string>
					? Parts extends readonly [infer TypeName extends TypedLiteralName]
						? [SkipToken<Rm>, TypedLiteralCast<TypeName, Lit>, Env]
						: [Rm, AstCol<Parts, W, NameAt, Pos>, Env]
					: [Rm, AstCol<Parts, W, NameAt, Pos>, Env]
			: SkipFailedExpressionWithEnv<Rm, FormatError<Errors["UNEXPECTED_TOKEN"], ["*"]>, Env>
		: never

/**
 * #385, ERR-14: a unary operand keeps the place of its first token, `At`, in a text parsed again for an error
 * (expression-place.ts). #393 (ERR-21): read where the operand is built (`PeekToken` reads are cached), not by an
 * alias around the operand parser: that layer cost a valid query an instantiation per operand.
 */
type ParseUnaryScalarUntyped<Tokens extends ParserMonad, Env extends ExprParseEnv> =
	PeekToken<Tokens> extends TokenKey<infer Prefix extends "!!" | "~">
		? SkipToken<Tokens> extends infer Rn extends ParserMonad
			? // PGT-61: prefix `!! tsquery`, SQLT-85: prefix `~ x`, a custom operator over a TRUE left side (operand rules)
				ParseUnaryScalarUntyped<Rn, Env> extends [
					infer Ru extends ParserMonad,
					infer U,
					infer EnvU extends ExprParseEnv,
				]
				? U extends DbtyperErrorShape
					? SkipFailedExpressionWithEnv<Ru, U, EnvU>
					: U extends ScalarExprAst
						? [Ru, NodeAt<AstCustomOp<Prefix, { kind: "true" }, U>, PeekToken<Tokens, "name">>, EnvU]
						: never
				: never
			: never
		: PeekToken<Tokens> extends TokenKey<"-">
			? SkipToken<Tokens> extends infer Rn extends ParserMonad
				? ParseUnaryScalarUntyped<Rn, Env> extends [
						infer Ru extends ParserMonad,
						infer U,
						infer EnvU extends ExprParseEnv,
					]
					? U extends DbtyperErrorShape
						? SkipFailedExpressionWithEnv<Ru, U, EnvU>
						: U extends ScalarExprAst
							? [Ru, NodeAt<AstUnary<"neg", U>, PeekToken<Tokens, "name">>, EnvU]
							: never
					: never
				: never
			: TryOperandScalarUntyped<Tokens, Env> extends [
						infer Tu extends ParserMonad,
						infer Bu,
						infer EnvB extends ExprParseEnv,
				  ]
				? Bu extends DbtyperErrorShape
					? SkipFailedExpressionWithEnv<Tu, Bu, EnvB>
					: Bu extends ScalarExprAst
						? ParsePgCastSuffixTail<Tu, NodeAt<Bu, PeekToken<Tokens, "name">>, EnvB["db"]> extends [
								infer Tp extends ParserMonad,
								infer Bp,
							]
							? Bp extends ScalarExprAst
								? ParsePostfixArrayIndexTail<Tp, Bp, EnvB>
								: Bp extends DbtyperErrorShape // #393: a cast tail's error goes on as the operand's
									? [Tp, Bp, EnvB]
									: never
							: never
						: never
				: never

type ParseMulLoopAfterFirstScalarUntyped<
	Tokens extends ParserMonad,
	Acc extends ScalarExprAst,
	Env extends ExprParseEnv,
> =
	PeekToken<Tokens> extends TokenKey<"*" | "/">
		? ParseMulRunScalarUntyped<Tokens, [Acc], [], Env>
		: PeekToken<Tokens> extends TokenKey<"%">
			? SkipToken<Tokens> extends infer R1 extends ParserMonad
				? ParseExpScalarUntyped<R1, Env> extends [
						infer R2 extends ParserMonad,
						infer E1,
						infer Env1 extends ExprParseEnv,
					]
					? E1 extends DbtyperErrorShape
						? SkipFailedExpressionWithEnv<R2, E1, Env1>
						: E1 extends ScalarExprAst
							? ParseMulLoopAfterFirstScalarUntyped<R2, DivisionNode<"mod", Acc, E1, Env1["db"]>, Env1>
							: never
					: never
				: never
			: [Tokens, Acc, Env]

/**
 * A run of `*` and `/` (both are `mul` nodes), collected as a chain (parse-expression-chain.ts). A `/` whose divisor
 * may give NULL in the dialect (#319, zero-divisor.ts) ends the run: it is its own marked node over the run so far.
 */
type ParseMulRunScalarUntyped<
	Tokens extends ParserMonad,
	Items extends readonly unknown[],
	Done extends readonly unknown[],
	Env extends ExprParseEnv,
> =
	PeekToken<Tokens> extends TokenKey<"*" | "/">
		? SkipToken<Tokens> extends infer R1 extends ParserMonad
			? ParseExpScalarUntyped<R1, Env> extends [
					infer R2 extends ParserMonad,
					infer E1,
					infer Env1 extends ExprParseEnv,
				]
				? E1 extends DbtyperErrorShape
					? SkipFailedExpressionWithEnv<R2, E1, Env1>
					: PeekToken<Tokens> extends TokenKey<"/">
						? IsZeroNullDivisor<E1, Env1["db"]> extends true
							? FinishChain<"mul", Items, Done> extends infer N extends ScalarExprAst
								? E1 extends ScalarExprAst
									? ParseMulLoopAfterFirstScalarUntyped<R2, ZeroNullBinary<"mul", N, E1>, Env1>
									: never
								: never
							: PushRunOperand<R2, Items, Done, E1, Env1>
						: PushRunOperand<R2, Items, Done, E1, Env1>
				: never
			: never
		: FinishChain<"mul", Items, Done> extends infer N extends ScalarExprAst
			? ParseMulLoopAfterFirstScalarUntyped<Tokens, N, Env>
			: never

type PushRunOperand<
	R2 extends ParserMonad,
	Items extends readonly unknown[],
	Done extends readonly unknown[],
	E1,
	Env1 extends ExprParseEnv,
> =
	PushChainOperand<"mul", Items, Done, E1> extends [
		infer I2 extends readonly unknown[],
		infer D2 extends readonly unknown[],
	]
		? ParseMulRunScalarUntyped<R2, I2, D2, Env1>
		: never

type ParseExpLoop<Tokens extends ParserMonad, Acc extends ScalarExprAst, Env extends ExprParseEnv> =
	PeekToken<Tokens> extends TokenKey<"^">
		? SkipToken<Tokens> extends infer R1 extends ParserMonad
			? ParseUnaryScalarUntyped<R1, Env> extends [
					infer R2 extends ParserMonad,
					infer E1,
					infer Env1 extends ExprParseEnv,
				]
				? E1 extends DbtyperErrorShape
					? SkipFailedExpressionWithEnv<R2, E1, Env1>
					: E1 extends ScalarExprAst
						? ParseExpLoop<R2, AstBinary<"exp", Acc, E1>, Env1>
						: never
				: never
			: never
		: [Tokens, Acc, Env]

type ParseExpScalarUntyped<Tokens extends ParserMonad, Env extends ExprParseEnv> =
	ParseUnaryScalarUntyped<Tokens, Env> extends [
		infer R0 extends ParserMonad,
		infer E0,
		infer Env0 extends ExprParseEnv,
	]
		? E0 extends DbtyperErrorShape
			? SkipFailedExpressionWithEnv<R0, E0, Env0>
			: E0 extends ScalarExprAst
				? ParseExpLoop<R0, E0, Env0>
				: never
		: never

/** An operand of `+` / `-` (EXPR-5): the unary operand, then `^`, then `* / %`; the `^` loop runs after the operand, not around it (#180: one level less of instantiation depth per nesting). */
export type ParseMulScalarUntypedEntry<Tokens extends ParserMonad, Env extends ExprParseEnv> =
	ParseUnaryScalarUntyped<Tokens, Env> extends [
		infer Ru extends ParserMonad,
		infer Eu,
		infer EnvU extends ExprParseEnv,
	]
		? Eu extends DbtyperErrorShape
			? SkipFailedExpressionWithEnv<Ru, Eu, EnvU>
			: Eu extends ScalarExprAst
				? ParseMulAfterUnary<Ru, Eu, EnvU>
				: never
		: never

type ParseMulAfterUnary<Tokens extends ParserMonad, First extends ScalarExprAst, Env extends ExprParseEnv> =
	ParseExpLoop<Tokens, First, Env> extends [infer R0 extends ParserMonad, infer E0, infer Env0 extends ExprParseEnv]
		? E0 extends DbtyperErrorShape
			? SkipFailedExpressionWithEnv<R0, E0, Env0>
			: E0 extends ScalarExprAst
				? ScalarAstNonNumericForMulHead<Env0["db"], E0> extends true
					? PeekToken<R0> extends infer P
						? P extends
								| TokenKey<"+">
								| TokenKey<"-">
								| TokenKey<"*">
								| TokenKey<"/">
								| TokenKey<"%">
								| TokenKey<"^">
							? SkipFailedExpressionWithEnv<
									R0,
									FormatError<Errors["INCOMPATIBLE_TYPES_IN_ARITHMETIC"], []>,
									Env0
								>
							: [R0, E0, Env0]
						: never
					: ParseMulLoopAfterFirstScalarUntyped<R0, E0, Env0>
				: never
		: never

/** A run of `+`, collected as a chain (parse-expression-chain.ts); `-` ends it. */
type ParseAddRunScalarUntyped<
	Tokens extends ParserMonad,
	Items extends readonly unknown[],
	Done extends readonly unknown[],
	Env extends ExprParseEnv,
	Steps extends readonly unknown[],
> =
	PeekToken<Tokens> extends TokenKey<"+">
		? SkipToken<Tokens> extends infer R1 extends ParserMonad
			? ParseMulScalarUntypedEntry<R1, Env> extends [
					infer R2 extends ParserMonad,
					infer E1,
					infer Env1 extends ExprParseEnv,
				]
				? E1 extends DbtyperErrorShape
					? SkipFailedExpressionWithEnv<R2, E1, Env1>
					: E1 extends ScalarExprAst
						? PushChainOperand<"add", Items, Done, E1> extends [
								infer I2 extends readonly unknown[],
								infer D2 extends readonly unknown[],
							]
							? ParseAddRunScalarUntyped<R2, I2, D2, Env1, Steps>
							: never
						: never
				: never
			: never
		: FinishChain<"add", Items, Done> extends infer N extends ScalarExprAst
			? ParseAddLoopAfterFirstScalarUntyped<Tokens, N, Env, [...Steps, 0]>
			: never

type ParseAddLoopAfterMinusScalarUntyped<
	Tokens extends ParserMonad,
	Acc extends ScalarExprAst,
	Env extends ExprParseEnv,
	Steps extends readonly unknown[],
> =
	PeekToken<Tokens> extends TokenKey<"-">
		? Steps extends AddSubStepsAtLimit
			? SkipFailedExpressionWithEnv<
					Tokens,
					FormatError<Errors["EXPRESSION_CHAIN_TOO_LONG"], [`${AddSubStepLimit}`]>,
					Env
				>
			: SkipToken<Tokens> extends infer R3 extends ParserMonad
				? ParseMulScalarUntypedEntry<R3, Env> extends [
						infer R4 extends ParserMonad,
						infer E2,
						infer Env2 extends ExprParseEnv,
					]
					? E2 extends DbtyperErrorShape
						? SkipFailedExpressionWithEnv<R4, E2, Env2>
						: E2 extends ScalarExprAst
							? ParseAddLoopAfterFirstScalarUntyped<
									R4,
									MergeScalarAstAddSub<"sub", Acc, E2>,
									Env2,
									[...Steps, 0]
								>
							: never
					: never
				: never
		: never

type MergeScalarAstAddSub<Op extends "add" | "sub", L extends ScalarExprAst, R extends ScalarExprAst> = Op extends "add"
	? AstBinary<"add", L, R>
	: AstBinary<"sub", L, R>

/**
 * `-` is not associative, so a chain of `-` (and `+` runs between them) stays left-nested: about 25 levels fit
 * (#174). `Steps` counts the `-` operators and the `+` runs; past {@link AddSubStepLimit} the parser says so instead of
 * running into TS2589. A `+` run of up to 8 operands counts as one step, which is generous for mixed chains.
 */
type AddSubStepLimit = 20

/** At least {@link AddSubStepLimit} elements. */
type AddSubStepsAtLimit = readonly [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, ...0[]]

export type ParseAddLoopAfterFirstScalarUntyped<
	Tokens extends ParserMonad,
	Acc extends ScalarExprAst,
	Env extends ExprParseEnv,
	Steps extends readonly unknown[] = [],
> =
	PeekToken<Tokens> extends TokenKey<"+">
		? ParseAddRunScalarUntyped<Tokens, [Acc], [], Env, Steps>
		: PeekToken<Tokens> extends TokenKey<"-">
			? ParseAddLoopAfterMinusScalarUntyped<Tokens, Acc, Env, Steps>
			: [Tokens, Acc, Env]

export type ArithOpToken = TokenKey<"+"> | TokenKey<"-"> | TokenKey<"*"> | TokenKey<"/"> | TokenKey<"%"> | TokenKey<"^">

/** After a leftmost operand: `^`, then `* / %`, then `+ -` (EXPR-5 precedence). */
export type ParseArithTailAfterFirstScalarUntyped<
	Tokens extends ParserMonad,
	Acc extends ScalarExprAst,
	Env extends ExprParseEnv,
> =
	ParseExpLoop<Tokens, Acc, Env> extends [infer R1 extends ParserMonad, infer E1, infer Env1 extends ExprParseEnv]
		? E1 extends DbtyperErrorShape
			? SkipFailedExpressionWithEnv<R1, E1, Env1>
			: E1 extends ScalarExprAst
				? ParseMulLoopAfterFirstScalarUntyped<R1, E1, Env1> extends [
						infer R2 extends ParserMonad,
						infer E2,
						infer Env2 extends ExprParseEnv,
					]
					? E2 extends DbtyperErrorShape
						? SkipFailedExpressionWithEnv<R2, E2, Env2>
						: E2 extends ScalarExprAst
							? ParseAddLoopAfterFirstScalarUntyped<R2, E2, Env2>
							: never
					: never
				: never
		: never
