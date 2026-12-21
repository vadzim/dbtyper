import type { JsqlDatabaseShape, JsqlSelectStatementResult } from "../core/jsql-shapes.ts"
import type { PeekToken, SkipToken } from "../lexer/parser-monad.ts"
import type { TokenEot } from "../lexer/sql-lexer.ts"
import type { TokenIdent } from "../lexer/sql-lexer.ts"
import type { TokenKey } from "../lexer/sql-lexer.ts"
import type { ParserMonad } from "../lexer/parser-monad.ts"
import type { FormatError, Errors, DbtyperErrorShape } from "../dbtyper-error.ts"
import type { EmptyExpressionParams, ExpressionParamsShape, ScalarExprAst } from "./parse-expression.ts"
import type { ParserRefErrorThirdSentinel } from "./parser-ref-error-third-sentinel.ts"
import type { CteDefsOnly, FromItemsOnly, MarkOuterScope, MergeScope, ScopeMap } from "./parser-scope.ts"
import type { WithErrorClause } from "./resolve-column-ref.ts"
import type { DbDialectOnlyError } from "../core/dialect.ts"
import type { SkipFailedStatement } from "./skip-statement.ts"
import type { ParseSelectWithCtes } from "./parse-select-cte.ts"
import type { ParseRawSelectList } from "./parse-select-list.ts"
import type { ParseFromJoinScope } from "./parse-select-from.ts"
import type { AddJoinReads, AddViewReads, ResolveSelectListFrom } from "./parse-select-resolve.ts"
import type { ParseDistinctOnList, DistinctOnError } from "./parse-select-distinct-on.ts"
import type { ParseSetOperationTail } from "./parse-select-set-op.ts"
import type { FinishSelectStatement } from "./parse-select-finish.ts"
import type { ParseSelectListLookahead } from "./parse-select-correlated.ts"

/** Avoid `extends TokenKey<"on">` — the closing `>` can be parsed as a comparison operator. */
export type TokenKeyOn = TokenKey<"on">

/**
 * Third slot of `[Tokens, Mid, Third]` is not correlated with `Mid` under `infer`; it may union with
 * error types from other branches. Strip non-scope constituents before `extends ScopeMap`.
 */
export type JoinScopeOnly<T> = Exclude<T, ParserRefErrorThirdSentinel | DbtyperErrorShape>

export type RawSelectItem =
	| { kind: "star" }
	| { kind: "param"; param: string; as?: string }
	| { kind: "expr"; ast: ScalarExprAst; as?: string; key?: string }

/** SQLT-67: an item's output name before the AST rules: the alias, else the source text kept for dialects with `exprKeys: "text"`. */
export type ItemAs<H> = H extends { as: infer A extends string }
	? A
	: H extends { key: infer K extends string }
		? K
		: undefined

/** With `exactOptionalPropertyTypes`, do not set `as: undefined` — omit the key instead. */
export type RawSelectParamItem<P extends string, As extends string | undefined> = [As] extends [undefined]
	? { kind: "param"; param: P }
	: { kind: "param"; param: P; as: As }

/**
 * Parse SELECT expression (does NOT consume terminator `;`).
 * Use this for SELECT in CREATE VIEW, subqueries, CTEs, etc.
 */
export type ParseSelectExpression<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Params extends ExpressionParamsShape = EmptyExpressionParams,
	OuterScope extends ScopeMap = {},
	CteBase extends ScopeMap = {},
> =
	PeekToken<Tokens> extends TokenIdent<"with">
		? SkipToken<Tokens> extends infer R1 extends ParserMonad
			? PeekToken<R1> extends TokenIdent<"recursive">
				? SkipToken<R1> extends infer R2 extends ParserMonad
					? ParseSelectWithCtes<R2, Db, Params, {}, OuterScope, CteBase, true>
					: never
				: ParseSelectWithCtes<R1, Db, Params, {}, OuterScope, CteBase, false>
			: never
		: ParseSelectCompound<Tokens, Db, Params, CteBase, OuterScope>

/** One SELECT (after the `SELECT` keyword), then any `UNION` / `INTERSECT` / `EXCEPT` arms (CORE-8). */
export type ParseSelectCompound<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Params extends ExpressionParamsShape,
	CteBase extends ScopeMap,
	OuterScope extends ScopeMap,
> =
	ParseSelectArm<Tokens, Db, Params, CteBase, OuterScope> extends [
		infer R extends ParserMonad,
		infer Db2 extends JsqlDatabaseShape,
		infer Res,
	]
		? Res extends JsqlSelectStatementResult
			? ParseSetOperationTail<R, Db2, Res, Params, CteBase, OuterScope>
			: [R, Db2, Res]
		: never

/**
 * Whether a SELECT reads its own ORDER BY, paging and locking clauses (an arm of a set operation does not: they are
 * the compound's); "distinct": yes, and the SELECT is DISTINCT (a locking clause is not allowed with it, SEL-44).
 */
export type SelectTrailing = boolean | "distinct"

/** One SELECT arm after the `SELECT` keyword, with its optional `DISTINCT`. */
export type ParseSelectArm<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Params extends ExpressionParamsShape,
	CteBase extends ScopeMap,
	OuterScope extends ScopeMap,
	Trailing extends SelectTrailing = true,
> =
	PeekToken<Tokens> extends TokenKey<"distinct">
		? SkipToken<Tokens> extends infer R0 extends ParserMonad
			? PeekToken<R0> extends TokenKey<"on">
				? DbDialectOnlyError<Db, "pg-distinct-on"> extends infer OnlyErr extends DbtyperErrorShape
					? SkipFailedStatement<R0, Db, OnlyErr>
					: ParseDistinctOnList<SkipToken<R0>, Db, Params, OuterScope> extends [
								infer R1 extends ParserMonad,
								infer OnAsts,
						  ]
						? OnAsts extends DbtyperErrorShape
							? SkipFailedStatement<R1, Db, OnAsts>
							: OnAsts extends readonly ScalarExprAst[]
								? ParseSelectAfterDistinct<
										R1,
										Db,
										Params,
										CteBase,
										OuterScope,
										OnAsts,
										Trailing extends false ? false : "distinct"
									>
								: never
						: never
				: ParseSelectAfterDistinct<
						R0,
						Db,
						Params,
						CteBase,
						OuterScope,
						readonly [],
						Trailing extends false ? false : "distinct" // SEL-44
					>
			: never
		: ParseSelectAfterDistinct<Tokens, Db, Params, CteBase, OuterScope, readonly [], Trailing>

/**
 * Parse SELECT statement (consumes terminator `;`).
 * Use this for top-level SELECT statements.
 */
export type ParseSelectStatement<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Params extends ExpressionParamsShape = EmptyExpressionParams,
> =
	ParseSelectExpression<Tokens, Db, Params, {}> extends [
		infer R1 extends ParserMonad,
		infer Db2 extends JsqlDatabaseShape,
		infer Res,
	]
		? Res extends DbtyperErrorShape
			? [R1, Db2, Res]
			: PeekToken<R1> extends TokenKey<";"> | TokenEot
				? [SkipToken<R1>, Db2, Res]
				: SkipFailedStatement<R1, Db2, FormatError<Errors["EXPECTED_SEMICOLON"], ["SELECT"]>>
		: never

/** `SELECT <Items> FROM`, at the first FROM item (#235: split out of {@link ParseSelectAfterDistinct}, nesting depth). */
type SelectFromClause<
	AfterFrom extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Params extends ExpressionParamsShape,
	CteBase extends ScopeMap,
	OuterScope extends ScopeMap,
	OnAsts extends readonly ScalarExprAst[],
	Trailing extends SelectTrailing,
	Items extends readonly RawSelectItem[],
	Grouping extends boolean,
> =
	// DML-21: a subquery of a `WITH … UPDATE | DELETE | INSERT` sees the CTEs of the outer scope in FROM
	ParseFromJoinScope<
		AfterFrom,
		Db,
		MergeScope<CteBase, CteDefsOnly<OuterScope>>,
		Params,
		MergeScope<CteBase, MarkOuterScope<OuterScope>>
	> extends [infer R extends ParserMonad, infer Mid, infer Tail]
		? Mid extends DbtyperErrorShape
			? Tail extends ParserRefErrorThirdSentinel
				? [R, Db, Mid]
				: never
			: Mid extends null
				? SelectAfterFromItems<R, Db, Params, CteBase, OuterScope, OnAsts, Trailing, Items, Tail, Grouping>
				: never
		: never

/** `SELECT <Items> FROM <items>`: the list resolved against the FROM scope (`Tail`), then the rest of the statement. */
export type SelectAfterFromItems<
	R extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Params extends ExpressionParamsShape,
	CteBase extends ScopeMap,
	OuterScope extends ScopeMap,
	OnAsts extends readonly ScalarExprAst[],
	Trailing extends SelectTrailing,
	Items extends readonly RawSelectItem[],
	Tail,
	Grouping extends boolean,
	Relist = null,
> = [JoinScopeOnly<Tail>] extends [never]
	? never
	: JoinScopeOnly<Tail> extends ScopeMap
		? MergeScope<
				FromItemsOnly<JoinScopeOnly<Tail>>,
				// #211: the CTEs of this statement are visible by name in every subquery
				MarkOuterScope<MergeScope<CteDefsOnly<CteBase>, OuterScope>>
			> extends infer MergedScope extends ScopeMap
			? ResolveSelectListFrom<
					Items,
					Db,
					FromItemsOnly<JoinScopeOnly<Tail>>,
					MergedScope,
					Params
				> extends infer Res
				? Res extends DbtyperErrorShape
					? [R, Db, WithErrorClause<Res, "SELECT list">]
					: DistinctOnError<OnAsts, Db, MergedScope, Params> extends infer OnErr extends DbtyperErrorShape
						? [R, Db, OnErr]
						: FinishSelectStatement<
								R,
								Db,
								AddViewReads<
									AddJoinReads<Res, Db, JoinScopeOnly<Tail>>,
									DistinctOnError<OnAsts, Db, MergedScope, Params>
								>,
								MergedScope,
								Params,
								Items,
								Trailing,
								FromItemsOnly<JoinScopeOnly<Tail>>,
								Grouping,
								Relist
							>
				: never
			: never
		: never

type ParseSelectAfterDistinct<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Params extends ExpressionParamsShape,
	CteBase extends ScopeMap = {},
	OuterScope extends ScopeMap = {},
	OnAsts extends readonly ScalarExprAst[] = readonly [],
	Trailing extends SelectTrailing = true,
> =
	// PGT-52: the current token of `Tagged` says whether the select (or a later clause) names `grouping`
	SkipToken<Tokens, "mentions grouping"> extends infer Tagged extends ParserMonad
		? SelectListTagged<Tagged, Db, Params, CteBase, OuterScope, OnAsts, Trailing>
		: never

type SelectListTagged<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Params extends ExpressionParamsShape,
	CteBase extends ScopeMap,
	OuterScope extends ScopeMap,
	OnAsts extends readonly ScalarExprAst[],
	Trailing extends SelectTrailing,
> =
	MergeScope<CteBase, MarkOuterScope<OuterScope>> extends infer MergedOuterScope extends ScopeMap
		? [keyof OuterScope] extends [never]
			? // SEL-35, no enclosing query: a list subquery can only fail to see the FROM items, never bind a name
				// elsewhere, so the one-pass parse is tried first and the look-ahead only after its error (no cost
				// for a list that parses)
				SelectListAndRest<
					Tokens,
					Db,
					Params,
					CteBase,
					OuterScope,
					OnAsts,
					Trailing,
					MergedOuterScope,
					PeekToken<Tokens, "stream">
				>
			: // inside a subquery a name of the list could bind to an enclosing level: look ahead first
				ParseSelectListLookahead<
					Tokens,
					PeekToken<Tokens, "stream">,
					Db,
					Params,
					CteBase,
					OuterScope,
					OnAsts,
					Trailing,
					MergedOuterScope
				>
		: never

/**
 * The SELECT list in the scope seen before FROM (`MergedOuterScope`), then FROM and the rest of the statement. With
 * `Retry` (the list position kept by `PeekToken<Tokens, "stream">`), an error in the list is tried again with the FROM
 * items visible (SEL-35, parse-select-correlated.ts).
 */
export type SelectListAndRest<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Params extends ExpressionParamsShape,
	CteBase extends ScopeMap,
	OuterScope extends ScopeMap,
	OnAsts extends readonly ScalarExprAst[],
	Trailing extends SelectTrailing,
	MergedOuterScope extends ScopeMap,
	Retry = null,
> = MergedOuterScope extends ScopeMap
	? ParseRawSelectList<Tokens, Db, Params, MergedOuterScope> extends [
			infer AfterList extends ParserMonad,
			infer Items,
		]
		? Items extends DbtyperErrorShape
			? Retry extends [infer Again extends ParserMonad]
				? ParseSelectListLookahead<
						Again,
						Retry,
						Db,
						Params,
						CteBase,
						OuterScope,
						OnAsts,
						Trailing,
						MergedOuterScope
					>
				: [AfterList, Db, Items]
			: Items extends readonly RawSelectItem[]
				? PeekToken<AfterList> extends TokenKey<"from">
					? SelectFromClause<
							SkipToken<AfterList>,
							Db,
							Params,
							CteBase,
							OuterScope,
							OnAsts,
							Trailing,
							Items,
							ListMentionsGrouping<Tokens>
						>
					: PeekToken<AfterList> extends
								| TokenKey<";">
								| TokenKey<")">
								| TokenKey<"union">
								| TokenKey<"intersect">
								| TokenKey<"except">
								| TokenKey<"where">
								| TokenKey<"group">
								| TokenKey<"having">
								| TokenKey<"window">
								| TokenKey<"order">
								| TokenKey<"limit">
								| TokenKey<"offset">
								| TokenKey<"fetch">
								| TokenKey<"returning"> // #244: INSERT … SELECT 1 RETURNING …
								| TokenKey<"on"> // #244: INSERT … SELECT 1 ON CONFLICT …
								| TokenEot
						? MergeScope<{}, MarkOuterScope<OuterScope>> extends infer MergedScope extends ScopeMap
							? ResolveSelectListFrom<Items, Db, {}, MergedScope, Params> extends infer Res
								? Res extends DbtyperErrorShape
									? [AfterList, Db, WithErrorClause<Res, "SELECT list">]
									: DistinctOnError<OnAsts, Db, MergedScope, Params> extends infer OnErr extends
												DbtyperErrorShape
										? [AfterList, Db, OnErr]
										: FinishSelectStatement<
												AfterList,
												Db,
												AddViewReads<Res, DistinctOnError<OnAsts, Db, MergedScope, Params>>,
												MergedScope,
												Params,
												Items,
												Trailing,
												{},
												ListMentionsGrouping<Tokens>
											>
								: never
							: never
						: SkipFailedStatement<AfterList, Db, FormatError<Errors["EXPECTED_FROM_AFTER_SELECT_LIST"], []>>
				: never
		: never
	: never

/** PGT-52: the SELECT list starts at a token tagged by `SkipToken<…, "mentions grouping">` when its text names the word. */
export type ListMentionsGrouping<Tokens extends ParserMonad> =
	PeekToken<Tokens> extends { mentions: true } ? true : false
