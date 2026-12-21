import type { JsqlDatabaseShape } from "../core/jsql-shapes.ts"
import type { PeekToken, SkipToken } from "../lexer/parser-monad.ts"
import type { TokenKey } from "../lexer/sql-lexer.ts"
import type { ParserMonad } from "../lexer/parser-monad.ts"
import type { FormatError, Errors, DbtyperErrorShape } from "../dbtyper-error.ts"
import type { EmptyExpressionParams, ExpressionParamsShape } from "./parse-expression.ts"
import type { ParserRefErrorThirdSentinel } from "./parser-ref-error-third-sentinel.ts"
import type { FromItemsOnly, MergeScope, ScopeMap } from "./parser-scope.ts"
import type { DialectFact } from "../core/dialect.ts"
import type { SkipFailedExpression } from "./skip-statement.ts"
import type { WithJoinReads } from "./parse-select-resolve.ts"
import type { ParseWhereExpression } from "./parse-where-expression.ts"
import type { ParseFromTableRef, ParseRightJoinedItem } from "./parse-select-from.ts"
import type { JoinScopeOnly, TokenKeyOn } from "./parse-select.ts"
import type { ParseParenNameList } from "./parse-select-cte.ts"
import type { NarrowPair, NarrowPairs, NarrowScope, ReadsOf, TargetsOf } from "./narrow-not-null.ts"
import type { ParseCommaGroup } from "./parse-select-join-comma.ts"
import type { ApplyJoinUsing, JoinKind, MarkJoinNullable, NaturalJoinColumns } from "./parse-select-join-using.ts"

export type ParseJoinChain<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape = EmptyExpressionParams,
	Narrowed extends NarrowPair = never,
	/** PGT-37: the enclosing queries' scope, which a LATERAL subquery sees (`{}` at the top level). */
	Enclosing extends ScopeMap = {},
> =
	PeekToken<Tokens> extends TokenKey<"inner">
		? ParseJoinAfterOptionalInner<SkipToken<Tokens>, Db, Scope, Params, Narrowed, Enclosing>
		: PeekToken<Tokens> extends TokenKey<"left">
			? ParseJoinAfterLeft<SkipToken<Tokens>, Db, Scope, Params, Narrowed, Enclosing>
			: PeekToken<Tokens> extends TokenKey<"right">
				? ParseJoinAfterRight<SkipToken<Tokens>, Db, Scope, Params, Narrowed, Enclosing>
				: PeekToken<Tokens> extends TokenKey<"full">
					? ParseJoinAfterFull<SkipToken<Tokens>, Db, Scope, Params, Narrowed, Enclosing>
					: PeekToken<Tokens> extends TokenKey<"natural">
						? ParseJoinAfterNatural<SkipToken<Tokens>, Db, Scope, Params, Narrowed, Enclosing>
						: PeekToken<Tokens> extends TokenKey<"cross">
							? ParseJoinAfterCross<SkipToken<Tokens>, Db, Scope, Params, Narrowed, Enclosing>
							: PeekToken<Tokens> extends TokenKey<"join">
								? ParseJoinAfterJoinKw<Tokens, Db, Scope, Params, Narrowed, Enclosing, "inner">
								: PeekToken<Tokens> extends TokenKey<",">
									? DialectFact<Db, "commaJoinScope"> extends "group"
										? ParseCommaGroup<SkipToken<Tokens>, Db, Scope, Params, Narrowed, Enclosing> // SEL-43
										: ParseCrossJoinItem<SkipToken<Tokens>, Db, Scope, Params, Narrowed, Enclosing> // SEL-43, SQLT-72
									: [Tokens, null, NarrowScope<Scope, Narrowed>] // CORE-25: the inner joins' narrowing, once

type NaturalJoinKind<T> =
	T extends TokenKey<"inner">
		? "inner"
		: T extends TokenKey<"left">
			? "left"
			: T extends TokenKey<"right">
				? "right"
				: T extends TokenKey<"full">
					? "full"
					: "none"

/** CORE-9: `NATURAL [INNER | LEFT | RIGHT | FULL [OUTER]] JOIN t`, after `NATURAL`. */
type ParseJoinAfterNatural<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape,
	Narrowed extends NarrowPair,
	Enclosing extends ScopeMap,
> =
	NaturalJoinKind<PeekToken<Tokens>> extends infer K extends JoinKind | "none"
		? K extends "none"
			? ParseJoinAfterJoinKw<Tokens, Db, Scope, Params, Narrowed, Enclosing, "inner", true>
			: SkipToken<Tokens> extends infer R1 extends ParserMonad
				? K extends JoinKind
					? PeekToken<R1> extends TokenKey<"outer">
						? SkipToken<R1> extends infer R2 extends ParserMonad
							? ParseJoinAfterJoinKw<R2, Db, Scope, Params, Narrowed, Enclosing, K, true>
							: never
						: ParseJoinAfterJoinKw<R1, Db, Scope, Params, Narrowed, Enclosing, K, true>
					: never
				: never
		: never

type ParseJoinAfterCross<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape,
	Narrowed extends NarrowPair,
	Enclosing extends ScopeMap,
> =
	PeekToken<Tokens> extends TokenKey<"join">
		? ParseCrossJoinItem<SkipToken<Tokens>, Db, Scope, Params, Narrowed, Enclosing>
		: [Tokens, FormatError<Errors["EXPECTED_JOIN_KEYWORD"], ["CROSS"]>, ParserRefErrorThirdSentinel]

/** The item of `CROSS JOIN`, or of a `,` where the comma is a join of equal rank (SQLite, SEL-43), then the rest of the chain. */
type ParseCrossJoinItem<
	AfterJ extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape,
	Narrowed extends NarrowPair,
	Enclosing extends ScopeMap,
> =
	ParseFromTableRef<AfterJ, Db, Scope, Params, false, Enclosing> extends [
		infer R0 extends ParserMonad,
		infer Mid,
		infer Third,
	]
		? Mid extends DbtyperErrorShape
			? Third extends ParserRefErrorThirdSentinel
				? [R0, Mid, ParserRefErrorThirdSentinel]
				: never
			: Mid extends null
				? [JoinScopeOnly<Third>] extends [never]
					? never
					: JoinScopeOnly<Third> extends ScopeMap
						? ParseJoinChain<R0, Db, JoinScopeOnly<Third>, Params, Narrowed, Enclosing>
						: never
				: never
		: never

type ParseJoinAfterOptionalInner<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape,
	Narrowed extends NarrowPair,
	Enclosing extends ScopeMap,
> =
	PeekToken<Tokens> extends TokenKey<"join">
		? ParseJoinAfterJoinKw<Tokens, Db, Scope, Params, Narrowed, Enclosing, "inner">
		: [Tokens, FormatError<Errors["EXPECTED_JOIN_KEYWORD"], ["INNER"]>, ParserRefErrorThirdSentinel]

type ParseJoinAfterLeft<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape,
	Narrowed extends NarrowPair,
	Enclosing extends ScopeMap,
> =
	PeekToken<Tokens> extends TokenKey<"outer">
		? ParseJoinAfterOptionalOuter<SkipToken<Tokens>, Db, Scope, Params, Narrowed, Enclosing>
		: PeekToken<Tokens> extends TokenKey<"join">
			? ParseJoinAfterJoinKw<Tokens, Db, Scope, Params, Narrowed, Enclosing, "left">
			: [Tokens, FormatError<Errors["EXPECTED_JOIN_KEYWORD"], ["LEFT"]>, ParserRefErrorThirdSentinel]

type ParseJoinAfterRight<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape,
	Narrowed extends NarrowPair,
	Enclosing extends ScopeMap,
> =
	PeekToken<Tokens> extends TokenKey<"outer">
		? ParseJoinAfterRightOuter<SkipToken<Tokens>, Db, Scope, Params, Narrowed, Enclosing>
		: PeekToken<Tokens> extends TokenKey<"join">
			? ParseJoinAfterJoinKw<Tokens, Db, Scope, Params, Narrowed, Enclosing, "right">
			: [Tokens, FormatError<Errors["EXPECTED_JOIN_KEYWORD"], ["RIGHT"]>, ParserRefErrorThirdSentinel]

type ParseJoinAfterRightOuter<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape,
	Narrowed extends NarrowPair,
	Enclosing extends ScopeMap,
> =
	PeekToken<Tokens> extends TokenKey<"join">
		? ParseJoinAfterJoinKw<Tokens, Db, Scope, Params, Narrowed, Enclosing, "right">
		: [Tokens, FormatError<Errors["EXPECTED_JOIN_KEYWORD"], ["RIGHT OUTER"]>, ParserRefErrorThirdSentinel]

type ParseJoinAfterFull<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape,
	Narrowed extends NarrowPair,
	Enclosing extends ScopeMap,
> =
	PeekToken<Tokens> extends TokenKey<"outer">
		? ParseJoinAfterFullOuter<SkipToken<Tokens>, Db, Scope, Params, Narrowed, Enclosing>
		: PeekToken<Tokens> extends TokenKey<"join">
			? ParseJoinAfterJoinKw<Tokens, Db, Scope, Params, Narrowed, Enclosing, "full">
			: [Tokens, FormatError<Errors["EXPECTED_JOIN_KEYWORD"], ["FULL"]>, ParserRefErrorThirdSentinel]

type ParseJoinAfterFullOuter<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape,
	Narrowed extends NarrowPair,
	Enclosing extends ScopeMap,
> =
	PeekToken<Tokens> extends TokenKey<"join">
		? ParseJoinAfterJoinKw<Tokens, Db, Scope, Params, Narrowed, Enclosing, "full">
		: [Tokens, FormatError<Errors["EXPECTED_JOIN_KEYWORD"], ["FULL OUTER"]>, ParserRefErrorThirdSentinel]

type ParseJoinAfterOptionalOuter<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape,
	Narrowed extends NarrowPair,
	Enclosing extends ScopeMap,
> =
	PeekToken<Tokens> extends TokenKey<"join">
		? ParseJoinAfterJoinKw<Tokens, Db, Scope, Params, Narrowed, Enclosing, "left">
		: [Tokens, FormatError<Errors["EXPECTED_JOIN_KEYWORD"], ["LEFT OUTER"]>, ParserRefErrorThirdSentinel]

type ParseJoinAfterJoinKw<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape,
	Narrowed extends NarrowPair,
	Enclosing extends ScopeMap,
	Kind extends JoinKind,
	Natural extends boolean = false,
> =
	PeekToken<Tokens> extends TokenKey<"join">
		? SkipToken<Tokens> extends infer AfterJ extends ParserMonad
			? JoinedItemRef<AfterJ, Db, Scope, Params, Enclosing, Kind> extends [
					infer R0 extends ParserMonad,
					infer Mid,
					infer Third,
				]
				? Mid extends DbtyperErrorShape
					? Third extends ParserRefErrorThirdSentinel
						? [R0, Mid, ParserRefErrorThirdSentinel]
						: never
					: Mid extends null
						? [JoinScopeOnly<Third>] extends [never]
							? never
							: JoinScopeOnly<Third> extends ScopeMap
								? Natural extends true
									? ParseJoinUsingChain<
											R0,
											Db,
											Scope,
											JoinScopeOnly<Third>,
											Kind,
											NaturalJoinColumns<Scope, JoinScopeOnly<Third>>,
											Params,
											KeptNarrowed<Kind, Narrowed>,
											Enclosing
										>
									: PeekToken<R0> extends TokenKey<"using">
										? ParseUsingColumnList<SkipToken<R0>> extends [
												infer R1 extends ParserMonad,
												infer Cols,
											]
											? Cols extends DbtyperErrorShape
												? [R1, Cols, ParserRefErrorThirdSentinel]
												: Cols extends readonly string[]
													? ParseJoinUsingChain<
															R1,
															Db,
															Scope,
															JoinScopeOnly<Third>,
															Kind,
															Cols[number],
															Params,
															KeptNarrowed<Kind, Narrowed>,
															Enclosing
														>
													: never
											: never
										: PeekToken<R0> extends TokenKeyOn
											? ParseJoinOn<
													R0,
													Db,
													MarkJoinNullable<Kind, Scope, JoinScopeOnly<Third>>,
													Params,
													Kind,
													KeptNarrowed<Kind, Narrowed>,
													Enclosing
												>
											: [
													R0,
													FormatError<Errors["EXPECTED_ON_AFTER_JOIN_TABLE"], []>,
													ParserRefErrorThirdSentinel,
												]
								: [
										R0,
										FormatError<Errors["EXPECTED_ON_AFTER_JOIN_TABLE"], []>,
										ParserRefErrorThirdSentinel,
									]
						: never
				: never
			: never
		: [Tokens, FormatError<Errors["EXPECTED_JOIN_KEYWORD"], [""]>, ParserRefErrorThirdSentinel]

/**
 * The item after `JOIN`. PGT-37: `RIGHT` / `FULL JOIN LATERAL` is error 1125, as in PostgreSQL ("the combining JOIN
 * type must be INNER or LEFT for a LATERAL reference"); other kinds read no extra token.
 */
type JoinedItemRef<
	AfterJ extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape,
	Enclosing extends ScopeMap,
	Kind extends JoinKind,
> = Kind extends "right" | "full"
	? PeekToken<AfterJ> extends TokenKey<"lateral">
		? [
				AfterJ,
				FormatError<Errors["LATERAL_JOIN_TYPE_MUST_BE_INNER_OR_LEFT"], [Uppercase<Kind>]>,
				ParserRefErrorThirdSentinel,
			]
		: ParseRightJoinedItem<AfterJ, Db, Scope, Params, Enclosing, Kind> // PGT-53: an implicitly LATERAL function
	: ParseFromTableRef<AfterJ, Db, Scope, Params, false, Enclosing>

/** `USING (a, b)` column list after `USING`. Returns `[Tokens, names | error]`. */
type ParseUsingColumnList<Tokens extends ParserMonad> =
	PeekToken<Tokens> extends TokenKey<"(">
		? ParseParenNameList<SkipToken<Tokens>, [], "using"> // #254: column keys, not written spellings
		: SkipFailedExpression<Tokens, FormatError<Errors["EXPECTED_ON_AFTER_JOIN_TABLE"], []>>

type ParseJoinUsingChain<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Old extends ScopeMap,
	Merged extends ScopeMap,
	Kind extends JoinKind,
	Cols extends string,
	Params extends ExpressionParamsShape,
	Narrowed extends NarrowPair,
	Enclosing extends ScopeMap,
> =
	ApplyJoinUsing<Kind, Old, Merged, Cols> extends infer Next
		? Next extends DbtyperErrorShape
			? [Tokens, Next, ParserRefErrorThirdSentinel]
			: Next extends ScopeMap
				? ParseJoinChain<Tokens, Db, Next, Params, Narrowed, Enclosing>
				: never
		: never

/**
 * CORE-26: a RIGHT or FULL join makes the columns of every earlier FROM item nullable again, so the narrowing of the
 * inner joins before it is dropped; a LEFT join keeps it (its new side has none yet).
 */
type KeptNarrowed<Kind extends JoinKind, Narrowed extends NarrowPair> = Kind extends "right" | "full" ? never : Narrowed

/**
 * CORE-10: the ON condition is any boolean expression, checked like a WHERE condition. CORE-25, CORE-26: the ON of an
 * inner join narrows the columns its top-level tests prove non-null; an outer join's ON narrows nothing. The pairs are
 * collected along the chain and applied once at its end (one mapped scope, not one per join: #105's 130 joins).
 */
type ParseJoinOn<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape,
	Kind extends JoinKind,
	Narrowed extends NarrowPair,
	Enclosing extends ScopeMap,
> =
	SkipToken<Tokens> extends infer R1 extends ParserMonad
		? ParseWhereExpression<R1, Db, Scope, Params, "JOIN ON", Kind extends "inner" ? true : false> extends [
				infer R2 extends ParserMonad,
				infer Err,
			]
			? Err extends DbtyperErrorShape
				? [R2, Err, ParserRefErrorThirdSentinel]
				: ParseJoinChain<
						R2,
						Db,
						WithJoinReads<Scope, ReadsOf<Err>>, // #210: a view's types the ON reads
						Params,
						Narrowed | NarrowPairs<Scope, TargetsOf<Err>>,
						Enclosing
					>
			: never
		: never
