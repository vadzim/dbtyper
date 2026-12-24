import type { DbtyperErrorShape, Errors, FormatError } from "../dbtyper-error.ts"
import type { ParserMonad, PeekToken, SkipToken } from "../lexer/parser-monad.ts"
import type { AsIdent, TokenEot, TokenIdent, TokenKey } from "../lexer/sql-lexer.ts"
import type { ExprParseEnv, ScalarExprAst, WindowSpecAst } from "./parse-expression-ast.ts"
import type { ParseOrScalarUntyped } from "./parse-expression-bool.ts"
import type { ParseOtherOpScalarUntyped } from "./parse-expression-other-op.ts"
import type { SkipFailedExpressionWithEnv } from "./skip-statement.ts"
import type { ParseOrderModifiers } from "./parse-order-modifiers.ts"
import type { NodeAt } from "./expression-place.ts"

/**
 * A window spec after its `(` up to and including the closing `)`: the content of an OVER clause (FN-27, FN-28) and of
 * a `WINDOW w AS (…)` definition (FN-30), one parser for both. An optional existing window name first (FN-31,
 * `OVER (w ORDER BY …)`), then `PARTITION BY`, `ORDER BY`, a frame. Returns `[rest, WindowSpecAst | error, env]`;
 * the name is checked against the WINDOW clause by the SELECT (parse-select-window.ts).
 */
export type ParseWindowSpec<Tokens extends ParserMonad, Env extends ExprParseEnv> =
	PeekToken<Tokens> extends TokenIdent<infer W extends string>
		? W extends FrameUnitWord
			? ParseWindowSpecBody<Tokens, null, Env>
			: ParseWindowSpecBody<SkipToken<Tokens>, W, Env> extends [
						infer R extends ParserMonad,
						infer Spec,
						infer Env2 extends ExprParseEnv,
				  ]
				? [R, NodeAt<Spec, PeekToken<Tokens, "name">>, Env2] // #391, ERR-14: the window name's place, for 4604
				: never
		: ParseWindowSpecBody<Tokens, null, Env>

/** The frame units that are identifiers to the lexer (`ROWS` is a keyword). */
type FrameUnitWord = "range" | "groups"

type ParseWindowSpecBody<Tokens extends ParserMonad, Ref extends string | null, Env extends ExprParseEnv> =
	PeekToken<Tokens> extends TokenKey<"partition">
		? SkipToken<Tokens> extends infer R1 extends ParserMonad
			? PeekToken<R1> extends TokenKey<"by">
				? ParseWindowPartitionByList<SkipToken<R1>, Env> extends [
						infer R2 extends ParserMonad,
						infer PartitionList,
						infer Env2 extends ExprParseEnv,
					]
					? PartitionList extends DbtyperErrorShape
						? SkipFailedExpressionWithEnv<R2, PartitionList, Env2>
						: PartitionList extends readonly ScalarExprAst[]
							? PeekToken<R2> extends TokenKey<"order">
								? ParseWindowOrderPart<
										R2,
										Ref,
										PartitionList,
										Env2,
										FormatError<Errors["EXPECTED_BY_AFTER_ORDER"], []>
									>
								: CloseWindowSpec<
										R2,
										Ref,
										PartitionList,
										readonly [],
										Env2,
										FormatError<Errors["EXPECTED_ORDER_BY_OR_CLOSE_PAREN_AFTER_PARTITION_BY"], []>
									>
							: never
					: never
				: SkipFailedExpressionWithEnv<R1, FormatError<Errors["EXPECTED_BY_AFTER_PARTITION"], []>, Env>
			: never
		: PeekToken<Tokens> extends TokenKey<"order">
			? ParseWindowOrderPart<
					Tokens,
					Ref,
					readonly [],
					Env,
					FormatError<Errors["EXPECTED_BY_AFTER_ORDER_IN_OVER_CLAUSE"], []>
				>
			: CloseWindowSpec<
					Tokens,
					Ref,
					readonly [],
					readonly [],
					Env,
					FormatError<Errors["EXPECTED_PARTITION_BY_OR_ORDER_BY_IN_OVER_CLAUSE"], []>
				>

/** `ORDER BY <list>` of a window spec (at `ORDER`), then its end. */
type ParseWindowOrderPart<
	Tokens extends ParserMonad,
	Ref extends string | null,
	PartitionList extends readonly ScalarExprAst[],
	Env extends ExprParseEnv,
	NoBy extends DbtyperErrorShape,
> =
	SkipToken<Tokens> extends infer R3 extends ParserMonad
		? PeekToken<R3> extends TokenKey<"by">
			? ParseWindowOrderByList<SkipToken<R3>, Env> extends [
					infer R4 extends ParserMonad,
					infer OrderList,
					infer Env4 extends ExprParseEnv,
				]
				? OrderList extends DbtyperErrorShape
					? SkipFailedExpressionWithEnv<R4, OrderList, Env4>
					: OrderList extends WindowSpecAst["order_by"]
						? CloseWindowSpec<
								R4,
								Ref,
								PartitionList,
								OrderList,
								Env4,
								FormatError<Errors["EXPECTED_CLOSE_PAREN_AFTER_OVER_CLAUSE"], []>
							>
						: never
				: never
			: SkipFailedExpressionWithEnv<R3, NoBy, Env>
		: never

/**
 * The end of a window spec: `)`, or a frame (`ROWS|RANGE|GROUPS …`; one that may be empty makes `first_value` /
 * `last_value` nullable, #320) then `)`. One
 * rule for every dialect (SQLT-51, PGT-3, #118). `Err` when neither comes.
 */
type CloseWindowSpec<
	Tokens extends ParserMonad,
	Ref extends string | null,
	PartitionList extends readonly ScalarExprAst[],
	OrderList extends WindowSpecAst["order_by"],
	Env extends ExprParseEnv,
	Err extends DbtyperErrorShape,
> =
	PeekToken<Tokens> extends TokenKey<")">
		? [
				SkipToken<Tokens>,
				{ ref: Ref; bare: false; partition_by: PartitionList; order_by: OrderList; frame: null },
				Env,
			]
		: (
					PeekToken<Tokens> extends TokenKey<"rows">
						? true
						: AsIdent<PeekToken<Tokens>> extends TokenIdent<FrameUnitWord>
							? true
							: false
			  ) extends true
			? ParseWindowFrameExtent<SkipToken<Tokens>, Env> extends [
					infer Rf extends ParserMonad,
					infer Offsets,
					infer EnvF extends ExprParseEnv,
					infer Empty extends boolean,
				]
				? Offsets extends readonly ScalarExprAst[]
					? FrameExcludeSkipped<Rf> extends [infer Re extends ParserMonad, infer Excl extends boolean]
						? PeekToken<Re> extends TokenKey<")">
							? [
									SkipToken<Re>,
									{
										ref: Ref
										bare: false
										partition_by: PartitionList
										order_by: OrderList
										frame: Offsets
										empty_frame: Empty extends true ? true : Excl
									},
									EnvF,
								]
							: SkipFailedExpressionWithEnv<Re, Err, EnvF>
						: never
					: SkipFailedExpressionWithEnv<
							Rf,
							Offsets extends DbtyperErrorShape
								? Offsets
								: FormatError<Errors["EXPECTED_CLOSE_PAREN_AFTER_OVER_CLAUSE"], []>,
							EnvF
						>
				: never
			: SkipFailedExpressionWithEnv<Tokens, Err, Env>

/**
 * `EXCLUDE …` after a frame is stepped over unchecked (functions.md "Not yet"). Returns `[rest, excludes]`: `excludes`
 * (#320) unless it is `EXCLUDE NO OTHERS` or `EXCLUDE TIES`, which keep the current row.
 */
type FrameExcludeSkipped<Tokens extends ParserMonad> =
	PeekToken<Tokens> extends TokenKey<"exclude">
		? SkipToken<Tokens> extends infer R1 extends ParserMonad
			? AsIdent<PeekToken<R1>> extends TokenIdent<"no" | "ties">
				? SkipToCloseParen<R1> extends [infer R extends ParserMonad, unknown]
					? [R, false]
					: never
				: SkipToCloseParen<R1> extends [infer R extends ParserMonad, unknown]
					? [R, true]
					: never
			: never
		: [Tokens, false]

type SkipToCloseParen<Tokens extends ParserMonad> =
	PeekToken<Tokens> extends TokenKey<")"> | TokenEot
		? [Tokens, null]
		: SkipToken<Tokens> extends infer Next extends ParserMonad
			? SkipToCloseParen<Next>
			: never

/**
 * After the frame unit: `BETWEEN <bound> AND <bound>` or one `<bound>` (the start; the end is the current row).
 * Returns `[rest, offsets (FN-35), env, empty]`: `empty` (#320) when the frame may not reach the current row, as the
 * start is `FOLLOWING` or the end `PRECEDING`.
 */
type ParseWindowFrameExtent<Tokens extends ParserMonad, Env extends ExprParseEnv> =
	PeekToken<Tokens> extends TokenKey<"between">
		? ParseFrameBound<SkipToken<Tokens>, Env, readonly []> extends [
				infer R1 extends ParserMonad,
				infer Acc,
				infer Env1 extends ExprParseEnv,
				infer D1 extends FrameBoundKind,
			]
			? Acc extends readonly ScalarExprAst[]
				? PeekToken<R1> extends TokenKey<"and">
					? ParseFrameBound<SkipToken<R1>, Env1, Acc> extends [
							infer R2 extends ParserMonad,
							infer Acc2,
							infer Env2 extends ExprParseEnv,
							infer D2 extends FrameBoundKind,
						]
						? [R2, Acc2, Env2, D1 extends "following" ? true : D2 extends "preceding" ? true : false]
						: never
					: [R1, null, Env1, false]
				: [R1, Acc, Env1, false]
			: never
		: ParseFrameBound<Tokens, Env, readonly []> extends [
					infer R1 extends ParserMonad,
					infer Acc,
					infer Env1 extends ExprParseEnv,
					infer D1 extends FrameBoundKind,
			  ]
			? [R1, Acc, Env1, D1 extends "following" ? true : false]
			: never

/**
 * `UNBOUNDED PRECEDING|FOLLOWING`, `CURRENT ROW` or `<expr> PRECEDING|FOLLOWING`; `null` in the slot when malformed.
 * Returns `[rest, offsets, env, kind]`, `kind` the direction of the bound (`current` for CURRENT ROW and on error).
 */
type ParseFrameBound<Tokens extends ParserMonad, Env extends ExprParseEnv, Acc extends readonly ScalarExprAst[]> =
	PeekToken<Tokens> extends TokenIdent<"unbounded">
		? SkipToken<Tokens> extends infer R1 extends ParserMonad
			? PeekToken<R1> extends TokenIdent<infer D extends FrameDirection>
				? [SkipToken<R1>, Acc, Env, D]
				: [R1, null, Env, "current"]
			: never
		: PeekToken<Tokens> extends TokenIdent<"current">
			? SkipToken<Tokens> extends infer R1 extends ParserMonad
				? PeekToken<R1> extends TokenKey<"row">
					? [SkipToken<R1>, Acc, Env, "current"]
					: [R1, null, Env, "current"]
				: never
			: ParseOtherOpScalarUntyped<Tokens, Env> extends [
						infer R1 extends ParserMonad,
						infer E,
						infer Env1 extends ExprParseEnv,
				  ]
				? E extends ScalarExprAst
					? PeekToken<R1> extends TokenIdent<infer D extends FrameDirection>
						? [SkipToken<R1>, readonly [...Acc, E], Env1, D]
						: [R1, null, Env1, "current"]
					: [R1, E, Env1, "current"]
				: never

type FrameDirection = "preceding" | "following"

type FrameBoundKind = FrameDirection | "current"

type ParseWindowPartitionByList<
	Tokens extends ParserMonad,
	Env extends ExprParseEnv,
	Acc extends readonly ScalarExprAst[] = readonly [],
> =
	ParseOrScalarUntyped<Tokens, Env> extends [
		infer R1 extends ParserMonad,
		infer Expr,
		infer Env1 extends ExprParseEnv,
	]
		? Expr extends DbtyperErrorShape
			? SkipFailedExpressionWithEnv<R1, Expr, Env1>
			: Expr extends ScalarExprAst
				? PeekToken<R1> extends TokenKey<",">
					? ParseWindowPartitionByList<SkipToken<R1>, Env1, readonly [...Acc, Expr]>
					: [R1, readonly [...Acc, Expr], Env1]
				: never
		: never

/** The terms of an ORDER BY list (window spec, aggregate ORDER BY): `expr [ASC|DESC] [NULLS FIRST|LAST]`, comma separated. */
export type ParseWindowOrderByList<
	Tokens extends ParserMonad,
	Env extends ExprParseEnv,
	Acc extends readonly { expr: ScalarExprAst; direction: "asc" | "desc" | null }[] = readonly [],
> =
	ParseOrScalarUntyped<Tokens, Env> extends [
		infer R1 extends ParserMonad,
		infer Expr,
		infer Env1 extends ExprParseEnv,
	]
		? Expr extends DbtyperErrorShape
			? SkipFailedExpressionWithEnv<R1, Expr, Env1>
			: Expr extends ScalarExprAst
				? ParseOrderModifiers<R1> extends [infer R2 extends ParserMonad, infer Dir, infer Err]
					? Err extends DbtyperErrorShape
						? SkipFailedExpressionWithEnv<R2, Err, Env1>
						: Dir extends "asc" | "desc" | null
							? ParseWindowOrderByListTail<R2, Env1, readonly [...Acc, { expr: Expr; direction: Dir }]>
							: never
					: never
				: never
		: never

type ParseWindowOrderByListTail<
	Tokens extends ParserMonad,
	Env extends ExprParseEnv,
	Acc extends readonly { expr: ScalarExprAst; direction: "asc" | "desc" | null }[],
> = PeekToken<Tokens> extends TokenKey<","> ? ParseWindowOrderByList<SkipToken<Tokens>, Env, Acc> : [Tokens, Acc, Env]
