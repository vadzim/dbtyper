import type { JsqlDatabaseShape } from "../core/jsql-shapes.ts"
import type { PeekToken, SkipToken } from "../lexer/parser-monad.ts"
import type { TokenKey } from "../lexer/sql-lexer.ts"
import type { ParserMonad } from "../lexer/parser-monad.ts"
import type { FormatError, Errors, DbtyperErrorShape } from "../dbtyper-error.ts"
import type { EmptyExpressionParams, ExpressionParamsShape } from "./parse-expression-ast.ts"
import type { ParserRefErrorThirdSentinel } from "./parser-ref-error-third-sentinel.ts"
import type { ScopeMap } from "./parser-scope.ts"
import type { DialectFact } from "../core/dialect.ts"
import type { SkipFailedExpression } from "./skip-statement.ts"
import type { WithJoinReads } from "./parse-select-user-types.ts"
import type { SourceRank } from "../core/jsql-view-reads.ts"
import type { ConditionClauses, ParseWhereExpression } from "./parse-where-expression.ts"
import type { ParseFromTableRef, ParseRightJoinedItem } from "./parse-select-from.ts"
import type { JoinScopeOnly, TokenKeyOn } from "./parse-select.ts"
import type { ParseParenNameList } from "./parse-select-cte.ts"
import type { NarrowPair, NarrowPairs, NarrowScope, ReadsOf, TargetsOf } from "./narrow-not-null.ts"
import type { ParseCommaGroup } from "./parse-select-join-comma.ts"
import type {
	ApplyJoinUsing,
	JoinKind,
	MarkJoinNullable,
	NaturalJoinColumns,
	UsingReads,
} from "./parse-select-join-using.ts"
import type { ErrorLeadArgs } from "./error-message-args.ts"
import type { ErrorAtListedName } from "./error-at-listed-name.ts"

export type ParseJoinChain<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape = EmptyExpressionParams,
	Narrowed extends NarrowPair = never,
	/** PGT-37: the enclosing queries' scope, which a LATERAL subquery sees (`{}` at the top level). */
	Enclosing extends ScopeMap = {},
> =
	PeekToken<Tokens> extends TokenKey<infer W extends keyof JoinKindWords>
		? ParseJoinAfterKindWord<SkipToken<Tokens>, Db, Scope, Params, Narrowed, Enclosing, JoinKindWords[W]>
		: PeekToken<Tokens> extends TokenKey<"natural">
			? ParseJoinAfterNatural<SkipToken<Tokens>, Db, Scope, Params, Narrowed, Enclosing>
			: PeekToken<Tokens> extends TokenKey<"cross">
				? ParseJoinAfterCross<SkipToken<Tokens>, Db, Scope, Params, Narrowed, Enclosing>
				: PeekToken<Tokens> extends TokenKey<"join">
					? ParseJoinAfterJoinKw<Tokens, Db, Scope, Params, Narrowed, Enclosing, "inner">
					: PeekToken<Tokens> extends TokenKey<",">
						? DialectFact<Db, "commaJoinScope"> extends "group"
							? ParseCommaGroup<SkipToken<Tokens>, Db, Scope, Params, Narrowed, Enclosing> // SEL-43
							: ParseItemThenJoins<SkipToken<Tokens>, Db, Scope, Params, Narrowed, Enclosing> // SEL-43, SQLT-72
						: [Tokens, null, NarrowScope<Scope, Narrowed>] // CORE-25: the inner joins' narrowing, once

/**
 * SEL-15: the words that open a join before `JOIN`, one row each (MOD-2): the join kind, whether `OUTER` may follow,
 * and the words named by 4200 when `JOIN` is missing.
 */
type JoinKindWords = {
	inner: { kind: "inner"; outer: false; label: "INNER" }
	left: { kind: "left"; outer: true; label: "LEFT" }
	right: { kind: "right"; outer: true; label: "RIGHT" }
	full: { kind: "full"; outer: true; label: "FULL" }
}

type JoinKindRow = { kind: JoinKind; outer: boolean; label: string }

/** After `INNER` / `LEFT` / `RIGHT` / `FULL`: the optional `OUTER` of its row, then `JOIN`. */
type ParseJoinAfterKindWord<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape,
	Narrowed extends NarrowPair,
	Enclosing extends ScopeMap,
	Row extends JoinKindRow,
> = Row["outer"] extends true
	? PeekToken<Tokens> extends TokenKey<"outer">
		? ExpectJoinWord<
				SkipToken<Tokens>,
				Db,
				Scope,
				Params,
				Narrowed,
				Enclosing,
				Row["kind"],
				`${Row["label"]} OUTER`
			>
		: ExpectJoinWord<Tokens, Db, Scope, Params, Narrowed, Enclosing, Row["kind"], Row["label"]>
	: ExpectJoinWord<Tokens, Db, Scope, Params, Narrowed, Enclosing, Row["kind"], Row["label"]>

type ExpectJoinWord<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape,
	Narrowed extends NarrowPair,
	Enclosing extends ScopeMap,
	Kind extends JoinKind,
	Label extends string,
> =
	PeekToken<Tokens> extends TokenKey<"join">
		? ParseJoinAfterJoinKw<Tokens, Db, Scope, Params, Narrowed, Enclosing, Kind>
		: [Tokens, FormatError<Errors["EXPECTED_JOIN_KEYWORD"], [Label]>, ParserRefErrorThirdSentinel]

/** CORE-9: `NATURAL [INNER | LEFT | RIGHT | FULL [OUTER]] JOIN t`, after `NATURAL`. */
type ParseJoinAfterNatural<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape,
	Narrowed extends NarrowPair,
	Enclosing extends ScopeMap,
> =
	PeekToken<Tokens> extends TokenKey<infer W extends keyof JoinKindWords>
		? SkipToken<Tokens> extends infer R1 extends ParserMonad
			? PeekToken<R1> extends TokenKey<"outer">
				? ParseJoinAfterJoinKw<
						SkipToken<R1>,
						Db,
						Scope,
						Params,
						Narrowed,
						Enclosing,
						JoinKindWords[W]["kind"],
						true
					>
				: ParseJoinAfterJoinKw<R1, Db, Scope, Params, Narrowed, Enclosing, JoinKindWords[W]["kind"], true>
			: never
		: ParseJoinAfterJoinKw<Tokens, Db, Scope, Params, Narrowed, Enclosing, "inner", true>

type ParseJoinAfterCross<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape,
	Narrowed extends NarrowPair,
	Enclosing extends ScopeMap,
> =
	PeekToken<Tokens> extends TokenKey<"join">
		? ParseItemThenJoins<SkipToken<Tokens>, Db, Scope, Params, Narrowed, Enclosing>
		: [Tokens, FormatError<Errors["EXPECTED_JOIN_KEYWORD"], ["CROSS"]>, ParserRefErrorThirdSentinel]

/**
 * One FROM item, then the rest of the join chain: the first item of FROM (`ParseFromJoinScope`), the item of
 * `CROSS JOIN`, or of a `,` where the comma is a join of equal rank (SQLite, SEL-43).
 */
export type ParseItemThenJoins<
	AfterJ extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape,
	Narrowed extends NarrowPair,
	Enclosing extends ScopeMap,
> =
	ParseFromTableRef<AfterJ, Db, Scope, Params, Enclosing> extends [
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
											Enclosing,
											"",
											false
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
															Enclosing,
															PeekToken<R0, "after">,
															true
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
	: ParseFromTableRef<AfterJ, Db, Scope, Params, Enclosing>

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
	ListAt extends string,
	Using extends boolean,
> =
	ApplyJoinUsing<Kind, Old, Merged, Cols> extends infer Next
		? Next extends DbtyperErrorShape
			? [
					Tokens,
					// ERR-14, #391: at the column of the USING list (`ListAt`: the text after `USING`)
					ErrorLeadArgs<Next, Errors["JOIN_USING_COLUMN_NOT_FOUND"]> extends [infer C extends string, string]
						? ErrorAtListedName<Next, ListAt, C>
						: Next,
					ParserRefErrorThirdSentinel,
				]
			: Next extends ScopeMap
				? ParseJoinChain<
						Tokens,
						Db,
						// #428: a view names the USING columns (a NATURAL JOIN's are the ones shared at each read)
						Using extends true ? WithJoinReads<Next, UsingReads<Db, Old, Merged, Cols>> : Next,
						Params,
						Narrowed,
						Enclosing
					>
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
		? // a concrete row in each branch, not one chosen by `Kind`: the checker settles a concrete row's choices once,
			// a chosen row costs ~10 instantiations per query (#396, bench:query)
			Kind extends "inner"
			? ParseWhereExpression<R1, Db, Scope, Params, ConditionClauses["inner JOIN ON"]> extends [
					infer R2 extends ParserMonad,
					infer Err,
				]
				? AfterJoinOn<R2, Err, Db, Scope, Params, Narrowed, Enclosing>
				: never
			: ParseWhereExpression<R1, Db, Scope, Params, ConditionClauses["outer JOIN ON"]> extends [
						infer R2 extends ParserMonad,
						infer Err,
				  ]
				? AfterJoinOn<R2, Err, Db, Scope, Params, Narrowed, Enclosing>
				: never
		: never

/** After the ON condition `Err` (its error, or its reads and targets): the chain goes on. */
type AfterJoinOn<
	Tokens extends ParserMonad,
	Err,
	Db extends JsqlDatabaseShape,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape,
	Narrowed extends NarrowPair,
	Enclosing extends ScopeMap,
> = Err extends DbtyperErrorShape
	? [Tokens, Err, ParserRefErrorThirdSentinel]
	: ParseJoinChain<
			Tokens,
			Db,
			WithJoinReads<Scope, ReadsOf<Err>, [SourceRank["on"], ""]>, // #210: a view's types the ON reads
			Params,
			Narrowed | NarrowPairs<Scope, TargetsOf<Err>>,
			Enclosing
		>
