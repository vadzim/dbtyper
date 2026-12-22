import type {
	AstAliasStar,
	AstArrayCtor,
	AstArraySubquery,
	AstArrayIndex,
	AstCol,
	AstQualifiedStar,
	ExprParseEnv,
	ScalarExprAst,
	ScalarIdentParts,
} from "./parse-expression-ast.ts"
import type { DbtyperErrorShape, Errors, FormatError } from "../dbtyper-error.ts"
import type { ParserMonad, PeekToken, SkipToken } from "../lexer/parser-monad.ts"
import type { AsIdent, TokenIdent, TokenKey, TokenString } from "../lexer/sql-lexer.ts"
import type { CallTail, ParseCallArgs } from "./parse-function-call.ts"
import type { ParseOptionalOverClause } from "./parse-function-call-tail.ts"
import type { CastGivesText, SqlCastTypeNorm } from "./resolve-cast.ts"
import type { MaximalIdentChain } from "./resolve-expression.ts"
import type {
	SkipBracketedUntil,
	SkipFailedExpressionWithEnv,
	UnbalancedParenAt,
	UnclosedOr,
} from "./skip-statement.ts"
import type { ParsePgCastSuffixTail } from "./parse-expression-cast.ts"
import type { ParseOrScalarUntyped } from "./parse-expression-bool.ts"
import type {
	TypedLiteralName,
	TypedLiteralTail,
	ParseMulScalarUntypedEntry,
	ParseAddLoopAfterFirstScalarUntyped,
	ArithOpToken,
	ParseArithTailAfterFirstScalarUntyped,
} from "./parse-expression-arith.ts"
import type { NestedTooDeepError, NestedEnv, EnvDepthIsAtLimit } from "./parse-expression-paren.ts"
import type { ParseAtTimeZone } from "./parse-expression-at-time-zone.ts"
import type { ParseParenScalarSelect } from "./parse-select-subquery.ts"
import type { JsqlSelectStatementResult } from "../core/jsql-shapes.ts"

export type ScalarAstNonNumericForMulHead<Db, E extends ScalarExprAst> = E extends { kind: "string" }
	? true
	: E extends { kind: "true" }
		? true
		: E extends { kind: "false" }
			? true
			: E extends { kind: "sql_null" }
				? true
				: E extends { kind: "neg"; inner: infer I extends ScalarExprAst }
					? ScalarAstNonNumericForMulHead<Db, I>
					: E extends {
								kind: "pg_cast"
								expr: infer Ic extends ScalarExprAst
								type_parts: infer Pc extends readonly string[]
						  }
						? SqlCastTypeNorm<Pc> extends infer Nc extends string
							? CastGivesText<Db, Nc> extends true
								? true
								: ScalarAstNonNumericForMulHead<Db, Ic>
							: ScalarAstNonNumericForMulHead<Db, Ic>
						: E extends {
									kind: "sql_cast"
									expr: infer Ics extends ScalarExprAst
									type_parts: infer Pcs extends readonly string[]
							  }
							? SqlCastTypeNorm<Pcs> extends infer Ncs extends string
								? CastGivesText<Db, Ncs> extends true
									? true
									: ScalarAstNonNumericForMulHead<Db, Ics>
								: ScalarAstNonNumericForMulHead<Db, Ics>
							: E extends { kind: "exists_subquery" }
								? true
								: E extends { kind: "in_subquery" }
									? true
									: E extends { kind: "array_ctor" | "array_subquery" }
										? true
										: E extends { kind: "array_index" }
											? true
											: false

/** Comma-separated contents of `ARRAY[ … ]`. */
type ParseArrayCtorElementsAccum<
	Tokens extends ParserMonad,
	Acc extends readonly ScalarExprAst[],
	Env extends ExprParseEnv,
> =
	PeekToken<Tokens> extends TokenKey<"]">
		? [SkipToken<Tokens>, Acc, Env]
		: ParseOrScalarUntyped<Tokens, Env> extends [
					infer R1 extends ParserMonad,
					infer Ele,
					infer Env1 extends ExprParseEnv,
			  ]
			? Ele extends DbtyperErrorShape
				? SkipFailedExpressionWithEnv<R1, Ele, Env1>
				: Ele extends ScalarExprAst
					? PeekToken<R1> extends TokenKey<"]">
						? [SkipToken<R1>, readonly [...Acc, Ele], Env1]
						: PeekToken<R1> extends TokenKey<",">
							? ParseArrayCtorElementsAccum<SkipToken<R1>, readonly [...Acc, Ele], Env1>
							: SkipFailedExpressionWithEnv<
									R1,
									FormatError<Errors["EXPECTED_COMMA_OR_CLOSE_BRACKET_IN_ARRAY_CONSTRUCTOR"], []>,
									Env1
								>
					: never
			: never

export type ParseArrayCtorAfterArrayKw<Tokens extends ParserMonad, Env extends ExprParseEnv> =
	PeekToken<Tokens> extends TokenKey<"(">
		? ParseArraySubquery<SkipToken<Tokens>, Env>
		: PeekToken<Tokens> extends TokenKey<"[">
			? SkipToken<Tokens> extends infer R1 extends ParserMonad
				? PeekToken<R1> extends TokenKey<"]">
					? [SkipToken<R1>, AstArrayCtor<readonly []>, Env]
					: ParseArrayCtorElementsAccum<R1, readonly [], Env> extends [
								infer R2 extends ParserMonad,
								infer Out,
								infer Env2 extends ExprParseEnv,
						  ]
						? Out extends DbtyperErrorShape
							? SkipFailedExpressionWithEnv<R2, Out, Env2>
							: Out extends readonly ScalarExprAst[]
								? [R2, AstArrayCtor<Out>, Env2]
								: never
						: never
				: never
			: never

/** #284: `ARRAY(SELECT …)` (`Tokens` after `(`): the subquery must project one column, as for a scalar subquery. */
type ParseArraySubquery<Tokens extends ParserMonad, Env extends ExprParseEnv> =
	PeekToken<Tokens> extends TokenKey<"select"> | TokenIdent<"with">
		? ParseParenScalarSelect<Tokens, Env["db"], Env["params"], Env["outerScope"]> extends [
				infer R extends ParserMonad,
				infer Sub,
			]
			? Sub extends JsqlSelectStatementResult
				? [R, AstArraySubquery<Sub>, Env]
				: [R, Sub, Env]
			: never
		: [Tokens, FormatError<Errors["EXPECTED_SELECT_IN_SUBQUERY"], []>, Env]

export type ParsePostfixArrayIndexTail<
	Tokens extends ParserMonad,
	Acc extends ScalarExprAst,
	Env extends ExprParseEnv,
> =
	PeekToken<Tokens> extends TokenKey<"[">
		? SkipToken<Tokens> extends infer Ri extends ParserMonad
			? ParseOrScalarUntyped<Ri, Env> extends [
					infer Rj extends ParserMonad,
					infer Idx,
					infer EnvIdx extends ExprParseEnv,
				]
				? Idx extends DbtyperErrorShape
					? SkipFailedExpressionWithEnv<Rj, Idx, EnvIdx>
					: Idx extends ScalarExprAst
						? PeekToken<Rj> extends TokenKey<"]">
							? ParsePostfixArrayIndexTail<SkipToken<Rj>, AstArrayIndex<Acc, Idx>, EnvIdx>
							: SkipFailedExpressionWithEnv<
									Rj,
									// FN-59's Check line keeps 4700 for a `[` never closed (not ERR-17's 1008, #388 SPEC-Q)
									FormatError<Errors["EXPECTED_CLOSE_BRACKET_AFTER_ARRAY_SUBSCRIPT"], []>,
									EnvIdx
								>
						: never
				: never
			: never
		: ParsePostfixWordTail<Tokens, Acc, Env>

/**
 * `<expr> COLLATE <name>` (name: identifier or quoted identifier): a postfix that keeps the operand's type, so it is
 * read and dropped. May repeat (`x COLLATE a COLLATE b`). Also `AT TIME ZONE` / `AT LOCAL` (#250), which bind as
 * tightly ({@link ParseAtTimeZone}).
 */
type ParsePostfixWordTail<Tokens extends ParserMonad, Acc extends ScalarExprAst, Env extends ExprParseEnv> =
	PeekToken<Tokens> extends TokenIdent<"collate">
		? SkipToken<Tokens> extends infer R1 extends ParserMonad
			? AsIdent<PeekToken<R1>> extends TokenIdent<string>
				? ParsePostfixWordTail<SkipToken<R1>, Acc, Env>
				: SkipFailedExpressionWithEnv<R1, FormatError<Errors["EXPECTED_COLLATION_NAME"], []>, Env>
			: never
		: PeekToken<Tokens> extends TokenKey<"at time zone" | "at local">
			? ParseAtTimeZone<Tokens, Acc, Env> extends [
					infer R2 extends ParserMonad,
					infer A2,
					infer Env2 extends ExprParseEnv,
				]
				? A2 extends ScalarExprAst
					? ParsePostfixWordTail<R2, A2, Env2>
					: [R2, A2, Env2]
				: never
			: [Tokens, Acc, Env]

/** A token that starts a postfix of {@link ParsePostfixWordTail}: the one list of them (#281). */
export type PostfixWordToken = TokenIdent<"collate"> | TokenKey<"at time zone" | "at local">

/** A function call (`Call`) and what may follow it: `::type`, `COLLATE`, an arithmetic tail (#235: nesting depth). */
type CallSuffixes<
	Rcall extends ParserMonad,
	Call,
	Env extends ExprParseEnv,
	EnvCall extends ExprParseEnv,
	ArithTail extends boolean,
> = Call extends ScalarExprAst
	? PeekToken<Rcall> extends TokenKey<"::"> | PostfixWordToken
		? ParsePgCastSuffixTail<Rcall, Call, Env["db"]> extends [
				infer Rcs extends ParserMonad,
				infer Casted extends ScalarExprAst,
			]
			? ParsePostfixWordTail<Rcs, Casted, EnvCall> extends [
					infer Rcc extends ParserMonad,
					infer CallC,
					infer EnvCc extends ExprParseEnv,
				]
				? CallC extends ScalarExprAst
					? [ArithTail, PeekToken<Rcc>] extends [true, ArithOpToken]
						? ParseArithTailAfterFirstScalarUntyped<Rcc, CallC, EnvCc>
						: [Rcc, CallC, EnvCc]
					: [Rcc, CallC, EnvCc]
				: never
			: never
		: [ArithTail, PeekToken<Rcall>] extends [true, ArithOpToken]
			? ParseArithTailAfterFirstScalarUntyped<Rcall, Call, EnvCall> // `now() - interval '1 day'`, `count(*) - 1`
			: [Rcall, Call, EnvCall]
	: [Rcall, Call, EnvCall]

/**
 * A function call after its name (`Rm` is at `(`): the arguments one nesting level deeper ({@link NestingLimit}),
 * FILTER / OVER, then `::` and COLLATE. With `ArithTail` the arithmetic after it too (the leftmost operand of an
 * expression); as the right operand of an operator (`x + f(y)`, `TryColumnOperandScalarUntyped`) it stops there, and
 * that operator's loop goes on (#180: a call was error 1007 there).
 */
export type ParseCallAfterName<
	Rm extends ParserMonad,
	Parts extends ScalarIdentParts,
	Env extends ExprParseEnv,
	ArithTail extends boolean,
> =
	EnvDepthIsAtLimit<Env> extends true
		? SkipFailedExpressionWithEnv<SkipToken<Rm>, NestedTooDeepError, Env>
		: ParseCallArgs<SkipToken<Rm>, Parts, NestedEnv<Env>> extends [
					infer After extends ParserMonad,
					infer Args,
					infer _EnvArgs extends ExprParseEnv,
					...infer ArgTail,
			  ]
			? Args extends DbtyperErrorShape
				? SkipFailedExpressionWithEnv<After, UnclosedOr<PeekToken<Rm, "stream">, Args>, Env> // ERR-17
				: Args extends readonly (ScalarExprAst | { kind: "star" })[]
					? Parts extends readonly [infer FnName extends string]
						? ParseOptionalOverClause<
								After,
								FnName,
								Args,
								Env,
								ArgTail extends [infer T extends CallTail] ? T : {}
							> extends [infer Rcall extends ParserMonad, infer Call, infer EnvCall extends ExprParseEnv]
							? CallSuffixes<Rcall, Call, Env, EnvCall, ArithTail>
							: never
						: SkipFailedExpressionWithEnv<
								After,
								FormatError<Errors["QUALIFIED_FUNCTION_NAMES_ARE_NOT_SUPPORTED"], []>,
								Env
							>
					: never
			: never

/** A token after an identifier chain that makes it more than a plain name: a call, a typed literal, a cast, a subscript (PGT-38), an operator, COLLATE. */
type IdentChainTailToken = TokenKey<"(" | "::" | "["> | TokenString<string> | ArithOpToken | PostfixWordToken

/**
 * An expression that starts with an identifier chain. The common case, a plain name followed by none of
 * {@link IdentChainTailToken}, is answered first (#231: the long chain of tests cost every column reference).
 */
export type ParseScalarExprUntypedFromIdent<Tokens extends ParserMonad, Env extends ExprParseEnv> =
	MaximalIdentChain<Tokens> extends [infer Rm extends ParserMonad, infer Parts, infer W extends string, infer NameAt]
		? PeekToken<Rm> extends IdentChainTailToken
			? ParseIdentChainTail<Rm, Parts, W, NameAt, Env>
			: Parts extends readonly ["__ats__" | "__qts__", ...unknown[]]
				? ParseIdentChainTail<Rm, Parts, W, NameAt, Env>
				: Parts extends ScalarIdentParts
					? [Rm, AstCol<Parts, W, NameAt>, Env]
					: never
		: never

type ParseIdentChainTail<
	Rm extends ParserMonad,
	Parts,
	W extends string,
	NameAt,
	Env extends ExprParseEnv,
> = Parts extends readonly ["__ats__", infer Al extends string]
	? PeekToken<Rm> extends TokenKey<"(">
		? SkipBracketedUntil<SkipToken<Rm>, TokenKey<")">> extends [infer After extends ParserMonad, infer Rs]
			? Rs extends DbtyperErrorShape
				? SkipFailedExpressionWithEnv<After, UnbalancedParenAt<PeekToken<Rm, "place">>, Env>
				: SkipFailedExpressionWithEnv<
						SkipToken<After>,
						FormatError<Errors["UNSUPPORTED_PARENTHESIZED_EXPRESSION"], []>,
						Env
					>
			: never
		: [Rm, AstAliasStar<Al, NameAt>, Env]
	: Parts extends readonly ["__qts__", infer Sch extends string, infer Tab extends string]
		? PeekToken<Rm> extends TokenKey<"(">
			? SkipBracketedUntil<SkipToken<Rm>, TokenKey<")">> extends [infer After extends ParserMonad, infer Rs]
				? Rs extends DbtyperErrorShape
					? SkipFailedExpressionWithEnv<After, UnbalancedParenAt<PeekToken<Rm, "place">>, Env>
					: SkipFailedExpressionWithEnv<
							SkipToken<After>,
							FormatError<Errors["UNSUPPORTED_PARENTHESIZED_EXPRESSION"], []>,
							Env
						>
				: never
			: [Rm, AstQualifiedStar<Sch, Tab, NameAt>, Env]
		: Parts extends ScalarIdentParts
			? PeekToken<Rm> extends TokenKey<"(">
				? ParseCallAfterName<Rm, Parts, Env, true>
				: PeekToken<Rm> extends infer Pa
					? Pa extends TokenString<infer Lit extends string>
						? Parts extends readonly [infer TypeName extends TypedLiteralName]
							? TypedLiteralTail<SkipToken<Rm>, TypeName, Lit, Env>
							: [Rm, AstCol<Parts, W, NameAt>, Env]
						: Pa extends TokenKey<"::">
							? ParsePgCastSuffixTail<Rm, AstCol<Parts, W, NameAt>, Env["db"]> extends [
									infer Rcast extends ParserMonad,
									infer Casted extends ScalarExprAst,
								]
								? PeekToken<Rcast> extends ArithOpToken
									? ParseArithTailAfterFirstScalarUntyped<Rcast, Casted, Env>
									: PeekToken<Rcast> extends PostfixWordToken // `s::text collate "C"`, `x::timestamp at time zone 'utc'`
										? ParsePostfixWordTail<Rcast, Casted, Env> extends [
												infer Rcc extends ParserMonad,
												infer CastC,
												infer EnvCc extends ExprParseEnv,
											]
											? CastC extends ScalarExprAst
												? PeekToken<Rcc> extends ArithOpToken
													? ParseArithTailAfterFirstScalarUntyped<Rcc, CastC, EnvCc>
													: [Rcc, CastC, EnvCc]
												: [Rcc, CastC, EnvCc]
											: never
										: [Rcast, Casted, Env]
								: never
							: Pa extends ArithOpToken
								? ParseArithTailAfterFirstScalarUntyped<Rm, AstCol<Parts, W, NameAt>, Env>
								: Pa extends TokenKey<"[">
									? ColumnSubscriptTail<Rm, AstCol<Parts, W, NameAt>, Env> // PGT-38: `tags[1]` is a subscript
									: Pa extends PostfixWordToken
										? ParsePostfixWordTail<Rm, AstCol<Parts, W, NameAt>, Env> extends [
												infer Rcl extends ParserMonad,
												infer Col,
												infer EnvCl extends ExprParseEnv,
											]
											? Col extends ScalarExprAst
												? PeekToken<Rcl> extends ArithOpToken
													? ParseArithTailAfterFirstScalarUntyped<Rcl, Col, EnvCl>
													: [Rcl, Col, EnvCl]
												: [Rcl, Col, EnvCl]
											: never
										: [Rm, AstCol<Parts, W, NameAt>, Env]
					: never
			: never

export type ParseScalarExprUntypedNonIdent<Tokens extends ParserMonad, Env extends ExprParseEnv> =
	ParseMulScalarUntypedEntry<Tokens, Env> extends [
		infer R0 extends ParserMonad,
		infer E0,
		infer Env0 extends ExprParseEnv,
	]
		? E0 extends DbtyperErrorShape
			? SkipFailedExpressionWithEnv<R0, E0, Env0>
			: E0 extends ScalarExprAst
				? ScalarAstNonNumericForMulHead<Env0["db"], E0> extends true
					? PeekToken<R0> extends infer P
						? P extends TokenKey<"+"> | TokenKey<"-"> | TokenKey<"*">
							? SkipFailedExpressionWithEnv<
									R0,
									FormatError<Errors["INCOMPATIBLE_TYPES_IN_ARITHMETIC"], []>,
									Env0
								>
							: [R0, E0, Env0]
						: never
					: ParseAddLoopAfterFirstScalarUntyped<R0, E0, Env0>
				: never
		: never

/** PGT-38: `col[i]` (a SQLite lexer reads `[x]` as a name) is a subscript, then the cast and arithmetic after it. */
type ColumnSubscriptTail<Tokens extends ParserMonad, Col extends ScalarExprAst, Env extends ExprParseEnv> =
	ParsePostfixArrayIndexTail<Tokens, Col, Env> extends [
		infer Ri extends ParserMonad,
		infer Ix,
		infer EnvI extends ExprParseEnv,
	]
		? Ix extends ScalarExprAst
			? ParsePgCastSuffixTail<Ri, Ix, EnvI["db"]> extends [
					infer Rc extends ParserMonad,
					infer Cx extends ScalarExprAst,
				]
				? PeekToken<Rc> extends ArithOpToken
					? ParseArithTailAfterFirstScalarUntyped<Rc, Cx, EnvI>
					: [Rc, Cx, EnvI]
				: never
			: [Ri, Ix, EnvI]
		: never
