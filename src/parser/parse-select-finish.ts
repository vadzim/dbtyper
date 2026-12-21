import type { JsqlDatabaseShape } from "../core/jsql-shapes.ts"
import type { PeekToken, SkipToken } from "../lexer/parser-monad.ts"
import type { TokenIdent, TokenKey } from "../lexer/sql-lexer.ts"
import type { ParserMonad } from "../lexer/parser-monad.ts"
import type { FormatError, Errors, DbtyperErrorShape } from "../dbtyper-error.ts"
import type { ExpressionParamsShape, ScalarExprAst } from "./parse-expression.ts"
import type { MergeScope, ScopeMap } from "./parser-scope.ts"
import type { SkipFailedExpression, SkipFailedStatement } from "./skip-statement.ts"
import type { ParseWhereExpression } from "./parse-where-expression.ts"
import type { AddViewReads, ViewReads } from "./parse-select-resolve.ts"
import type { HavingTargetsOf, ParseOptionalGroupHaving, SelectGroupClauseMeta } from "./parse-select-group-by.ts"
import type { GroupedColumnsOnly, GroupedProjKeys, GroupedProjValidationOutcome } from "./parse-select-grouped.ts"
import type { ParseRawSelectList } from "./parse-select-list.ts"
import type { ParseOptionalOrderByTokens, ParseOptionalPagingTokens } from "./parse-select-order-limit.ts"
import type { ParseOptionalWindowClause, WindowDefs, WindowUsesError } from "./parse-select-window.ts"
import type { HavingKeyTargets, NarrowSelect, ReadsOf, TargetsOf } from "./narrow-not-null.ts"
import type { GroupedSelectResult } from "./parse-select-grouped-rows.ts"
import type { RawSelectItem, SelectTrailing } from "./parse-select.ts"
import type { ParseLockingClauses } from "./parse-select-locking.ts"
import type { SelectItemsNeedGroupedProjRules } from "./parse-select-grouped-aggregate.ts"
import type { GroupingContext } from "./parse-select-grouping.ts"
import type { AddOneRowMark } from "./scalar-subquery-one-row.ts"

type SelectAfterWhereAndGroupHaving<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Res0,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape,
	Items extends readonly RawSelectItem[],
	Trailing extends SelectTrailing,
	NFrom extends ScopeMap,
	NScope extends ScopeMap,
	Grouping extends boolean,
	Relist,
> =
	ParseOptionalGroupHaving<Tokens, Db, Scope, Params, Items, Grouping> extends readonly [
		infer T1 extends ParserMonad,
		infer Gh,
		infer Meta extends SelectGroupClauseMeta,
	]
		? Gh extends DbtyperErrorShape
			? [T1, Db, Gh]
			: GroupedProjValidationOutcome<Db, Items, Meta, Scope, Grouping> extends infer V
				? V extends DbtyperErrorShape
					? [T1, Db, V]
					: // SEL-36: a correlated subquery of a grouped list reads only grouped columns of this level
						Relist extends {
								kept: infer Kept
								from: infer From extends ScopeMap
								outer: infer Outer extends ScopeMap
						  }
						? Kept extends [infer L extends ParserMonad]
							? GroupedProjKeys<Db, Items, Meta, Scope> extends infer Keys extends
									readonly ScalarExprAst[]
								? ParseRawSelectList<
										L,
										Db,
										Params,
										MergeScope<GroupedColumnsOnly<From, Keys>, Outer>
									> extends [infer _Rl extends ParserMonad, infer Regrouped]
									? Regrouped extends DbtyperErrorShape
										? [T1, Db, UngroupedInSubqueryError<Regrouped>]
										: SelectAfterGroupClauses<
												T1,
												Db,
												Res0,
												Scope,
												Params,
												Items,
												Trailing,
												NFrom,
												NScope,
												Meta,
												Gh,
												Grouping
											>
									: never
								: SelectAfterGroupClauses<
										T1,
										Db,
										Res0,
										Scope,
										Params,
										Items,
										Trailing,
										NFrom,
										NScope,
										Meta,
										Gh,
										Grouping
									>
							: never
						: SelectAfterGroupClauses<
								T1,
								Db,
								Res0,
								Scope,
								Params,
								Items,
								Trailing,
								NFrom,
								NScope,
								Meta,
								Gh,
								Grouping
							>
				: never
		: never

/**
 * SEL-36: 3403 for a select-list subquery that reads an ungrouped column of this level, naming the column when the
 * error of the regrouped parse names it. An aggregate inside the subquery is the subquery's own, so it does not group
 * an outer column (SEL-Q7: PostgreSQL treats an aggregate of outer columns only as the outer query's; here it is 3403).
 */
type UngroupedInSubqueryError<E> = FormatError<
	Errors["GROUPED_SELECT_REQUIRES_COLUMN_TO_APPEAR_IN_GROUP_BY_OR_INSIDE_AN_AGGREGATE"],
	[
		`: ${E extends { __sql_parser_error__: `Unknown qualified column ${infer Q}.${infer C}` }
			? `${Q}.${C} is`
			: E extends { __sql_parser_error__: `Unknown column ${infer C} in ${string}` }
				? `${C} is`
				: "a column of this query is"} read by a subquery in the SELECT list; an aggregate inside the subquery does not count, so add the column to GROUP BY or aggregate it outside the subquery`,
	]
>

/** After GROUP BY / HAVING and their checks: WINDOW, then ORDER BY and paging. */
type SelectAfterGroupClauses<
	T1 extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Res0,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape,
	Items extends readonly RawSelectItem[],
	Trailing extends SelectTrailing,
	NFrom extends ScopeMap,
	NScope extends ScopeMap,
	Meta extends SelectGroupClauseMeta,
	Gh,
	Grouping extends boolean,
> =
	ParseOptionalWindowClause<
		T1,
		Db,
		Scope,
		Params,
		Grouping extends true ? readonly [Items, Meta["group_key_asts"]] : null
	> extends [infer Tw extends ParserMonad, infer Wc]
		? Wc extends DbtyperErrorShape
			? [Tw, Db, Wc]
			: Wc extends { windows: infer Wins extends WindowDefs; reads: infer Wr }
				? WindowUsesError<Items, Wins, Db> extends infer Ue extends DbtyperErrorShape
					? [Tw, Db, Ue]
					: PeekToken<Tw> extends TokenKey<"where" | "group" | "having">
						? SkipFailedStatement<Tw, Db, FormatError<Errors["WINDOW_CLAUSE_MISPLACED"], []>>
						: // #210: a view's types HAVING and GROUP BY read; FN-35: and the window definitions
							AddViewReads<
									AddViewReads<
										AddViewReads<
											// CORE-24: a HAVING test of a GROUP BY key column narrows it; CORE-30: grouped aggregates
											GroupedSelectResult<
												Res0,
												Items,
												Db,
												NFrom,
												NScope,
												Params,
												HavingKeyTargets<NScope, HavingTargetsOf<Meta>, Meta["group_key_asts"]>,
												Meta["group_key_asts"]
											>,
											Gh
										>,
										ViewReads<Db, Meta["group_key_asts"], Scope>
									>,
									Wr
							  > extends infer Res
							? Trailing extends false
								? [Tw, Db, Res] // an arm after a set operator: ORDER BY / paging belong to the whole compound
								: ParseSelectTrailingClauses<
											Tw,
											Db,
											Scope,
											Params,
											SelectOutputNames<Res>,
											Wins,
											[Db, Meta, Items, Trailing],
											Grouping extends true ? readonly [Items, Meta["group_key_asts"]] : null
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
												: [Rt, Db, AddOneRowMark<AddViewReads<Res, Te>, Items, Meta, Rest[0]>]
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
	LockCtx = "",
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
								E1,
								LockBanIn<LockCtx>,
								PeekToken<T1> extends PagingToken ? true : false
							>
						: AfterTrailing<T2, E1, PeekToken<T1> extends PagingToken ? true : false>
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
						: AfterTrailing<T4, E1, PeekToken<T3> extends PagingToken ? true : false>
					: never
		: never

type PagingToken = TokenKey<"limit" | "offset" | "fetch">

/** E1: the user types a CREATE VIEW's ORDER BY reads (#212), else null; `Paged`: was there paging (CORE-31). */
type AfterTrailing<T extends ParserMonad, E1, Paged extends boolean> =
	PeekToken<T> extends TokenKey<"window">
		? SkipFailedExpression<T, FormatError<Errors["WINDOW_CLAUSE_MISPLACED"], []>> // FN-34
		: [T, E1, Paged]

type LockBanIn<LockCtx> = LockCtx extends string
	? LockCtx
	: LockCtx extends [
				infer D,
				infer M extends SelectGroupClauseMeta,
				infer I extends readonly RawSelectItem[],
				infer T,
		  ]
		? LockBanOf<D, M, I, T>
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
> =
	PeekToken<Tokens> extends TokenKey<"where">
		? SkipToken<Tokens> extends infer Rw0 extends ParserMonad
			? ParseWhereExpression<
					Rw0,
					Db,
					Scope,
					Params,
					"WHERE",
					true,
					Grouping extends true ? readonly [Items, null] : null
				> extends [infer Rw extends ParserMonad, infer We]
				? We extends DbtyperErrorShape
					? [Rw, Db, We]
					: // CORE-24: the WHERE's top-level tests narrow the FROM items' columns
						NarrowSelect<Res, Items, Db, From, Scope, Params, TargetsOf<We>> extends [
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
								Items,
								Trailing,
								NFrom,
								NScope,
								Grouping,
								Relist
							>
						: never
				: never
			: never
		: SelectAfterWhereAndGroupHaving<Tokens, Db, Res, Scope, Params, Items, Trailing, From, Scope, Grouping, Relist>
