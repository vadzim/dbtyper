import type { JsqlDatabaseShape } from "../core/jsql-shapes.ts"
import type { PeekToken, SkipToken } from "../lexer/parser-monad.ts"
import type { TokenKey } from "../lexer/sql-lexer.ts"
import type { ParserMonad } from "../lexer/parser-monad.ts"
import type { FormatError, Errors, DbtyperErrorShape } from "../dbtyper-error.ts"
import type { ExpressionParamsShape } from "./parse-expression.ts"
import type { ScopeMap } from "./parser-scope.ts"
import type { SkipFailedExpression, SkipFailedStatement } from "./skip-statement.ts"
import type { ParseWhereExpression } from "./parse-where-expression.ts"
import type { AddViewReads, ViewReads } from "./parse-select-resolve.ts"
import type { HavingTargetsOf, ParseOptionalGroupHaving, SelectGroupClauseMeta } from "./parse-select-group-by.ts"
import type { GroupedProjValidationOutcome } from "./parse-select-grouped.ts"
import type { ParseOptionalOrderByTokens, ParseOptionalPagingTokens } from "./parse-select-order-limit.ts"
import type { ParseOptionalWindowClause, WindowDefs, WindowUsesError } from "./parse-select-window.ts"
import type { HavingKeyTargets, NarrowSelect, NarrowSelectByPairs, ReadsOf, TargetsOf } from "./narrow-not-null.ts"
import type { RawSelectItem } from "./parse-select.ts"
import type { GroupingContext } from "./parse-select-grouping.ts"

type SelectAfterWhereAndGroupHaving<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Res0,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape,
	Items extends readonly RawSelectItem[],
	Trailing extends boolean,
	NFrom extends ScopeMap,
	NScope extends ScopeMap,
	Grouping extends boolean,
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
					: ParseOptionalWindowClause<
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
										? SkipFailedStatement<
												Tw,
												Db,
												FormatError<Errors["WINDOW_CLAUSE_MISPLACED"], []>
											>
										: // #210: a view's types HAVING and GROUP BY read; FN-35: and the window definitions
											AddViewReads<
													AddViewReads<
														AddViewReads<
															// CORE-24: a HAVING test of a GROUP BY key column narrows it
															NarrowSelectByPairs<
																Res0,
																Items,
																Db,
																NFrom,
																NScope,
																Params,
																HavingKeyTargets<
																	NScope,
																	HavingTargetsOf<Meta>,
																	Meta["group_key_asts"]
																>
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
															Grouping extends true
																? readonly [Items, Meta["group_key_asts"]]
																: null
													  > extends [infer Rt extends ParserMonad, infer Te, ...infer Rest]
													? Te extends DbtyperErrorShape
														? [Rt, Db, Te]
														: [PeekToken<Tw>, PeekToken<Rt>] extends [
																	TokenKey<"order" | "limit" | "offset" | "fetch">,
																	SetOperationToken,
															  ]
															? SkipFailedStatement<
																	Rt,
																	Db,
																	FormatError<
																		Errors["ORDER_OR_LIMIT_BEFORE_SET_OPERATOR"],
																		[]
																	>
																>
															: [
																	Rt,
																	Db,
																	AddOneRowMark<
																		AddViewReads<Res, Te>,
																		Items,
																		Meta,
																		Rest[0]
																	>,
																]
													: never
											: never
								: never
						: never
				: never
		: never

/**
 * CORE-31: a SELECT with no GROUP BY, HAVING or paging carries its items (`one_row_items`), so a scalar subquery can ask
 * whether it is an aggregate query that always returns one row (the aggregate test needs the dialect, which only the
 * expression resolver has).
 */
type AddOneRowMark<
	Res,
	Items extends readonly RawSelectItem[],
	Meta extends SelectGroupClauseMeta,
	Paged,
> = Meta["has_having_clause"] extends true
	? Res
	: Meta["have_explicit_group_by"] extends true
		? Res
		: Paged extends true
			? Res
			: Res & { one_row_items: Items }

type SetOperationToken = TokenKey<"union" | "intersect" | "except">

export type SelectOutputNames<Res> = Res extends { returning: infer Ret } ? keyof Ret & string : never

/** Optional `ORDER BY …` then optional paging; does not change projection type (`Res`). */
export type ParseSelectTrailingClauses<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape,
	OutNames extends string,
	Wins extends WindowDefs = {},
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
					: PeekToken<T2> extends TokenKey<"window">
						? SkipFailedExpression<T2, FormatError<Errors["WINDOW_CLAUSE_MISPLACED"], []>> // FN-34
						: [T2, E1, PeekToken<T1> extends TokenKey<"limit" | "offset" | "fetch"> ? true : false] // E1: the user types a CREATE VIEW's ORDER BY reads (#212), else null; then: was there paging (CORE-31)
				: never
		: never

export type FinishSelectStatement<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Res,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape,
	Items extends readonly RawSelectItem[],
	Trailing extends boolean,
	From extends ScopeMap,
	Grouping extends boolean = false,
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
								Grouping
							>
						: never
				: never
			: never
		: SelectAfterWhereAndGroupHaving<Tokens, Db, Res, Scope, Params, Items, Trailing, From, Scope, Grouping>
