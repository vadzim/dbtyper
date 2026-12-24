import type { JsqlDatabaseShape } from "../core/jsql-shapes.ts"
import type { PeekToken, SkipToken } from "../lexer/parser-monad.ts"
import type { TokenIdent, TokenKey } from "../lexer/sql-lexer.ts"
import type { ParserMonad } from "../lexer/parser-monad.ts"
import type { FormatError, Errors, DbtyperErrorShape } from "../dbtyper-error.ts"
import type { ExpressionParamsShape, ScalarExprAst } from "./parse-expression-ast.ts"
import type { ScopeMap } from "./parser-scope.ts"
import type { SkipFailedExpression, SkipFailedStatement } from "./skip-statement.ts"
import type { ConditionClauses, ParseWhereExpression } from "./parse-where-expression.ts"
import type { AddViewReads, MergeViewReads, ViewReads } from "./parse-select-user-types.ts"
import type { HavingTargetsOf, ParseOptionalGroupHaving, SelectGroupClauseMeta } from "./parse-select-group-by.ts"
import type { GroupedProjValidationOutcome } from "./parse-select-grouped.ts"
import type { ParseOptionalOrderByTokens, ParseOptionalPagingTokens } from "./parse-select-order-limit.ts"
import type { ParseOptionalWindowClause, WindowDefs, WindowUsesError } from "./parse-select-window.ts"
import type { HavingKeyTargets, NarrowSelect, ReadsOf, TargetsOf } from "./narrow-not-null.ts"
import type { GroupedSelectResult, GroupingSetsSelectResult } from "./parse-select-grouped-rows.ts"
import type { RawSelectItem, SelectTrailing } from "./parse-select.ts"
import type { ParseLockingClauses } from "./parse-select-locking.ts"
import type { SelectItemsNeedGroupedProjRules } from "./parse-select-grouped-aggregate.ts"
import type { GroupingContext } from "./parse-select-grouping.ts"
import type { AddOneRowMark } from "./scalar-subquery-one-row.ts"
import type { SubqueryGroupedCheck } from "./parse-select-regrouped.ts"

/**
 * The facts of one SELECT that the clauses after FROM read, one row (#372) in place of a parameter per feature:
 * `items` the raw list, `trailing` (SEL-44: `"distinct"` for DISTINCT, `false` for an arm before a set operator),
 * `grouping` (PGT-52: the text names `grouping`), `relist` (SEL-36: `{ kept, from, outer }` when the list holds a
 * correlated subquery, else `null`).
 */
type SelectTail = {
	items: readonly RawSelectItem[]
	trailing: SelectTrailing
	grouping: boolean
	relist: unknown
}

/** SEL-50: the grouping-set facts of a GROUP BY meta. */
type GroupingSetsOf<Meta extends SelectGroupClauseMeta> = NonNullable<Meta["grouping_sets"]>

/** PGT-52: the context a `grouping` call is checked in (`null` when the text never names the word). */
type GroupingCtxOf<Sel extends SelectTail, Keys extends readonly ScalarExprAst[] | null> = Sel["grouping"] extends true
	? readonly [Sel["items"], Keys]
	: null

type SelectAfterWhereAndGroupHaving<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Res0,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape,
	Sel extends SelectTail,
	NFrom extends ScopeMap,
	NScope extends ScopeMap,
> =
	ParseOptionalGroupHaving<Tokens, Db, Scope, Params, Sel["items"], Sel["grouping"]> extends readonly [
		infer T1 extends ParserMonad,
		infer Gh,
		infer Meta extends SelectGroupClauseMeta,
	]
		? Gh extends DbtyperErrorShape
			? [T1, Db, Gh]
			: GroupedProjValidationOutcome<Db, Sel["items"], Meta, Scope, Sel["grouping"]> extends infer V
				? V extends DbtyperErrorShape
					? [T1, Db, V]
					: Sel["relist"] extends null
						? SelectAfterGroupClauses<T1, Db, Res0, Scope, Params, Sel, NFrom, NScope, Meta, Gh>
						: SubqueryGroupedCheck<T1, Db, Params, Sel, Meta, Scope> extends [
									infer T2 extends ParserMonad,
									infer Se,
							  ]
							? Se extends DbtyperErrorShape
								? [T2, Db, Se]
								: SelectAfterGroupClauses<T2, Db, Res0, Scope, Params, Sel, NFrom, NScope, Meta, Gh>
							: never
				: never
		: never

/** After GROUP BY / HAVING and their checks: WINDOW, then ORDER BY and paging. */
type SelectAfterGroupClauses<
	T1 extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Res0,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape,
	Sel extends SelectTail,
	NFrom extends ScopeMap,
	NScope extends ScopeMap,
	Meta extends SelectGroupClauseMeta,
	Gh,
	Grp extends GroupingContext | null = GroupingCtxOf<Sel, Meta["group_key_asts"]>,
> =
	ParseOptionalWindowClause<T1, Db, Scope, Params, Grp> extends [infer Tw extends ParserMonad, infer Wc]
		? Wc extends DbtyperErrorShape
			? [Tw, Db, Wc]
			: Wc extends { windows: infer Wins extends WindowDefs; reads: infer Wr }
				? WindowUsesError<Sel["items"], Wins, Db> extends infer Ue extends DbtyperErrorShape
					? [Tw, Db, Ue]
					: PeekToken<Tw> extends TokenKey<"where" | "group" | "having">
						? SkipFailedStatement<Tw, Db, FormatError<Errors["WINDOW_CLAUSE_MISPLACED"], []>>
						: // #210: a view's types HAVING and GROUP BY read; FN-35: and the window definitions
							AddViewReads<
									AddViewReads<
										AddViewReads<
											// CORE-24: a HAVING test of a GROUP BY key column narrows it; CORE-30: grouped aggregates
											Meta extends { grouping_sets: infer Gs extends GroupingSetsOf<Meta> }
												? GroupingSetsSelectResult<
														Res0,
														Sel["items"],
														Db,
														NFrom,
														NScope,
														Params,
														HavingTargetsOf<Meta>,
														Meta["group_key_asts"],
														Gs
													> // SEL-50
												: GroupedSelectResult<
														Res0,
														Sel["items"],
														Db,
														NFrom,
														NScope,
														Params,
														HavingKeyTargets<
															NScope,
															HavingTargetsOf<Meta>,
															Meta["group_key_asts"]
														>,
														Meta["group_key_asts"]
													>,
											Gh
										>,
										ViewReads<Db, Meta["group_key_asts"], Scope>
									>,
									Wr
							  > extends infer Res
							? Sel["trailing"] extends false
								? [Tw, Db, Res] // an arm after a set operator: ORDER BY / paging belong to the whole compound
								: ParseSelectTrailingClauses<
											Tw,
											Db,
											Scope,
											Params,
											SelectOutputNames<Res>,
											Wins,
											{ db: Db; meta: Meta; sel: Sel },
											Grp
									  > extends [infer Rt extends ParserMonad, infer Te, ...infer Rest]
									? Te extends DbtyperErrorShape
										? [Rt, Db, Te]
										: [PeekToken<Tw>, PeekToken<Rt>] extends [TokenIdent<"for">, SetOperationToken]
											? // SEL-44: a locking clause on a branch of a set operation
												SkipFailedStatement<
													Rt,
													Db,
													FormatError<
														Errors["LOCKING_CLAUSE_NOT_ALLOWED"],
														["FOR UPDATE", "UNION/INTERSECT/EXCEPT"]
													>
												>
											: [PeekToken<Tw>, PeekToken<Rt>] extends [
														TokenKey<"order" | "limit" | "offset" | "fetch">,
														SetOperationToken,
												  ]
												? SkipFailedStatement<
														Rt,
														Db,
														FormatError<Errors["ORDER_OR_LIMIT_BEFORE_SET_OPERATOR"], []>
													>
												: [
														Rt,
														Db,
														AddOneRowMark<
															AddViewReads<Res, Te>,
															Sel["items"],
															Meta,
															Rest[0]
														>,
													]
									: never
							: never
				: never
		: never

type SetOperationToken = TokenKey<"union" | "intersect" | "except">

export type SelectOutputNames<Res> = Res extends { returning: infer Ret } ? keyof Ret & string : never

/**
 * Optional `ORDER BY …`, then paging and locking clauses in either order (SEL-34, SEL-44); does not change the projection
 * type (`Res`). `LockCtx`: the construct a locking clause is not allowed with ("" for none), or the parts of the SELECT
 * that tell it, read only when there is a `FOR` ({@link LockBanOf}: no cost for the SELECTs without one).
 */
export type ParseSelectTrailingClauses<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape,
	OutNames extends string,
	Wins extends WindowDefs = {},
	LockCtx extends string | LockFacts = "",
	Grp extends GroupingContext | null = null,
> =
	ParseOptionalOrderByTokens<Tokens, Db, Scope, Params, OutNames, Wins, Grp> extends [
		infer T1 extends ParserMonad,
		infer E1,
	]
		? E1 extends DbtyperErrorShape
			? SkipFailedExpression<T1, E1>
			: ParseOptionalPagingTokens<T1, Db, Scope, Params> extends [infer T2 extends ParserMonad, infer E2]
				? E2 extends DbtyperErrorShape
					? SkipFailedExpression<T2, E2>
					: PeekToken<T2> extends TokenIdent<"for">
						? TrailingLocks<
								T2,
								Db,
								Scope,
								Params,
								MergeViewReads<E1, E2>,
								LockBanIn<LockCtx>,
								PeekToken<T1> extends PagingToken ? true : false
							>
						: AfterTrailing<T2, MergeViewReads<E1, E2>, PeekToken<T1> extends PagingToken ? true : false>
				: never
		: never

/** SEL-44: the locking clauses at `T2` (`FOR`), then paging when none came before them (`Paged`). */
type TrailingLocks<
	T2 extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape,
	E1,
	LockBan extends string,
	Paged extends boolean,
> =
	ParseLockingClauses<T2, Db, Scope, LockBan> extends [infer T3 extends ParserMonad, infer E3]
		? E3 extends DbtyperErrorShape
			? [T3, E3]
			: Paged extends true
				? AfterTrailing<T3, E1, true>
				: ParseOptionalPagingTokens<T3, Db, Scope, Params> extends [infer T4 extends ParserMonad, infer E4]
					? E4 extends DbtyperErrorShape
						? SkipFailedExpression<T4, E4>
						: AfterTrailing<T4, MergeViewReads<E1, E4>, PeekToken<T3> extends PagingToken ? true : false>
					: never
		: never

type PagingToken = TokenKey<"limit" | "offset" | "fetch">

/** E1: the user types a CREATE VIEW's ORDER BY and paging read (#212, #428), else null; `Paged`: was there paging (CORE-31). */
type AfterTrailing<T extends ParserMonad, E1, Paged extends boolean> =
	PeekToken<T> extends TokenKey<"window">
		? SkipFailedExpression<T, FormatError<Errors["WINDOW_CLAUSE_MISPLACED"], []>> // FN-34
		: [T, E1, Paged]

/** The facts of a SELECT a locking clause reads ({@link LockBanOf}), handed over unread. */
type LockFacts = { db: unknown; meta: SelectGroupClauseMeta; sel: SelectTail }

type LockBanIn<LockCtx> = LockCtx extends string
	? LockCtx
	: LockCtx extends LockFacts
		? LockBanOf<LockCtx["db"], LockCtx["meta"], LockCtx["sel"]["items"], LockCtx["sel"]["trailing"]>
		: ""

/**
 * SEL-44: what a locking clause of this SELECT is not allowed with, as PostgreSQL names it ("" for nothing): GROUP BY,
 * HAVING, an aggregate or a window function in the list, DISTINCT (`Trailing` "distinct").
 */
type LockBanOf<
	Db,
	Meta extends SelectGroupClauseMeta,
	Items extends readonly RawSelectItem[],
	Trailing,
> = Meta["have_explicit_group_by"] extends true
	? "GROUP BY"
	: Meta["has_having_clause"] extends true
		? "HAVING"
		: SelectItemsNeedGroupedProjRules<Db, Meta, Items> extends true
			? "aggregate functions"
			: ItemsHaveWindow<Items> extends true
				? "window functions"
				: Trailing extends "distinct"
					? "DISTINCT"
					: ""

type ItemsHaveWindow<Items extends readonly RawSelectItem[]> = true extends {
	[K in keyof Items]: Items[K] extends { kind: "expr"; ast: { over: unknown } } ? true : false
}[number]
	? true
	: false

export type FinishSelectStatement<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Res,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape,
	Items extends readonly RawSelectItem[],
	Trailing extends SelectTrailing,
	From extends ScopeMap,
	/** PGT-52: the text of the SELECT names `grouping` (parse-select-grouping.ts). */
	Grouping extends boolean = false,
	/** SEL-36: `{ kept, from, outer }` when the list holds a correlated subquery (parse-select-correlated.ts), else `null`. */
	Relist = null,
> = SelectAfterWhere<
	Tokens,
	Db,
	Res,
	Scope,
	Params,
	{ items: Items; trailing: Trailing; grouping: Grouping; relist: Relist },
	From
>

type SelectAfterWhere<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Res,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape,
	Sel extends SelectTail,
	From extends ScopeMap,
> =
	PeekToken<Tokens> extends TokenKey<"where">
		? SkipToken<Tokens> extends infer Rw0 extends ParserMonad
			? ParseWhereExpression<
					Rw0,
					Db,
					Scope,
					Params,
					ConditionClauses["SELECT WHERE"],
					GroupingCtxOf<Sel, null>
				> extends [infer Rw extends ParserMonad, infer We]
				? We extends DbtyperErrorShape
					? [Rw, Db, We]
					: // CORE-24: the WHERE's top-level tests narrow the FROM items' columns
						NarrowSelect<Res, Sel["items"], Db, From, Scope, Params, TargetsOf<We>> extends [
								infer Res1,
								infer NFrom extends ScopeMap,
								infer NScope extends ScopeMap,
						  ]
						? SelectAfterWhereAndGroupHaving<
								Rw,
								Db,
								AddViewReads<Res1, ReadsOf<We>>,
								Scope,
								Params,
								Sel,
								NFrom,
								NScope
							>
						: never
				: never
			: never
		: SelectAfterWhereAndGroupHaving<Tokens, Db, Res, Scope, Params, Sel, From, Scope>
