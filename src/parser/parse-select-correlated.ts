import type { JsqlDatabaseShape } from "../core/jsql-shapes.ts"
import type { ParserMonad, PeekToken, SkipToken } from "../lexer/parser-monad.ts"
import type { TokenEot, TokenKey } from "../lexer/sql-lexer.ts"
import type { DbtyperErrorShape } from "../dbtyper-error.ts"
import type { ExpressionParamsShape, ScalarExprAst } from "./parse-expression-ast.ts"
import type { CteDefsOnly, FromItemsOnly, MergeScope, ScopeMap } from "./parser-scope.ts"
import type { ParseRawSelectList } from "./parse-select-list.ts"
import type { ParseFromJoinScope } from "./parse-select-from.ts"
import type {
	JoinScopeOnly,
	RawSelectItem,
	SelectAfterFromItems,
	ListMentionsGrouping,
	SelectListAndRest,
	SelectTrailing,
} from "./parse-select.ts"

/**
 * SEL-35: a SELECT list is read before its FROM clause, but a subquery in it may read the FROM items (a correlated
 * subquery). When the list holds a subquery, the parser looks ahead: it skips the list ({@link SkipSelectList}),
 * parses the FROM items, then parses the list from its start with those items visible to its subqueries, and goes on
 * after the FROM items. A list without a subquery, a SELECT without FROM, or a FROM clause with an error take the
 * one-pass path (`SelectListAndRest`), so their cost and their first error stay as they were.
 *
 * The list is read twice: `Kept` is `PeekToken<Tokens, "stream">`, the same position as `Tokens`. The
 * second read lexes nothing (every token read is a cached `SkipToken` instantiation).
 */
export type ParseSelectListLookahead<
	Tokens extends ParserMonad,
	Kept,
	Db extends JsqlDatabaseShape,
	Params extends ExpressionParamsShape,
	CteBase extends ScopeMap,
	OuterScope extends ScopeMap,
	OnAsts extends readonly ScalarExprAst[],
	Trailing extends SelectTrailing,
	MergedOuterScope extends ScopeMap,
> =
	SkipSelectList<Tokens> extends [infer AtEnd extends ParserMonad, infer HasSubquery]
		? HasSubquery extends true
			? PeekToken<AtEnd> extends TokenKey<"from">
				? ParseFromJoinScope<
						SkipToken<AtEnd>,
						Db,
						MergeScope<CteBase, CteDefsOnly<OuterScope>>,
						Params,
						MergedOuterScope
					> extends [infer R extends ParserMonad, infer Mid, infer Tail]
					? Mid extends null
						? CorrelatedSelectList<
								R,
								Kept,
								Db,
								Params,
								CteBase,
								OuterScope,
								OnAsts,
								Trailing,
								MergedOuterScope,
								Tail
							>
						: Kept extends [infer Again extends ParserMonad]
							? SelectListAndRest<
									Again,
									Db,
									Params,
									CteBase,
									OuterScope,
									OnAsts,
									Trailing,
									MergedOuterScope
								>
							: never
					: never
				: Kept extends [infer Again extends ParserMonad]
					? SelectListAndRest<Again, Db, Params, CteBase, OuterScope, OnAsts, Trailing, MergedOuterScope>
					: never
			: Kept extends [infer Again extends ParserMonad]
				? SelectListAndRest<Again, Db, Params, CteBase, OuterScope, OnAsts, Trailing, MergedOuterScope>
				: never
		: never

/** The list parsed with the FROM items `Tail` visible to its subqueries, then the statement after the FROM items `R`. */
type CorrelatedSelectList<
	R extends ParserMonad,
	Kept,
	Db extends JsqlDatabaseShape,
	Params extends ExpressionParamsShape,
	CteBase extends ScopeMap,
	OuterScope extends ScopeMap,
	OnAsts extends readonly ScalarExprAst[],
	Trailing extends SelectTrailing,
	MergedOuterScope extends ScopeMap,
	Tail,
> = [JoinScopeOnly<Tail>] extends [never]
	? never
	: JoinScopeOnly<Tail> extends ScopeMap
		? Kept extends [infer Again extends ParserMonad]
			? ParseRawSelectList<
					Again,
					Db,
					Params,
					MergeScope<FromItemsOnly<JoinScopeOnly<Tail>>, MergedOuterScope>
				> extends [infer AfterList extends ParserMonad, infer Items]
				? Items extends DbtyperErrorShape
					? [AfterList, Db, Items]
					: PeekToken<AfterList> extends TokenKey<"from">
						? Items extends readonly RawSelectItem[]
							? SelectAfterFromItems<
									R,
									Db,
									Params,
									CteBase,
									OuterScope,
									OnAsts,
									Trailing,
									Items,
									Tail,
									ListMentionsGrouping<PeekToken<Again>>,
									{
										kept: Kept
										from: FromItemsOnly<JoinScopeOnly<Tail>>
										outer: MergedOuterScope
									}
								>
							: never
						: // the look-ahead stopped where the list does not end: read it the one-pass way
							Kept extends [infer Again2 extends ParserMonad]
							? SelectListAndRest<
									Again2,
									Db,
									Params,
									CteBase,
									OuterScope,
									OnAsts,
									Trailing,
									MergedOuterScope
								>
							: never
				: never
			: never
		: never

/**
 * Where a SELECT list without FROM ends, at its own level: a later clause, `)`, `;` or the end of the text. The one-pass
 * reader (`SelectListAndRest`) and the look-ahead ({@link SkipSelectList}) share it: the look-ahead is right only
 * while both agree.
 */
export type SelectListEnd =
	| TokenKey<";">
	| TokenKey<")">
	| TokenKey<"where">
	| TokenKey<"group">
	| TokenKey<"having">
	| TokenKey<"window">
	| TokenKey<"order">
	| TokenKey<"limit">
	| TokenKey<"offset">
	| TokenKey<"fetch">
	| TokenKey<"union">
	| TokenKey<"intersect">
	| TokenKey<"except">
	| TokenKey<"returning"> // #244: INSERT … SELECT 1 RETURNING …
	| TokenKey<"on"> // #244: INSERT … SELECT 1 ON CONFLICT …
	| TokenEot

/**
 * Skips a SELECT list: `[stream at the token that ends it, true when it holds a subquery]`. A `FROM` ends it unless it
 * follows `DISTINCT` (`a IS DISTINCT FROM b`); brackets nest. A subquery is `SELECT` or `WITH` inside brackets.
 */
type SkipSelectList<
	Tokens extends ParserMonad,
	Depth extends readonly unknown[] = [],
	HasSubquery extends boolean = false,
	AfterDistinct extends boolean = false,
> =
	PeekToken<Tokens> extends { kind: "ident" | "int" | "float" | "string" | "param" | "indexed_param" }
		? SkipSelectList<SkipToken<Tokens>, Depth, HasSubquery, false> // #395: a name or a value ends nothing, one test
		: PeekToken<Tokens> extends TokenKey<"(" | "[">
			? SkipSelectList<SkipToken<Tokens>, [...Depth, 0], HasSubquery, false>
			: Depth extends readonly [unknown, ...infer Outer]
				? PeekToken<Tokens> extends TokenKey<")" | "]">
					? SkipSelectList<SkipToken<Tokens>, Outer, HasSubquery, false>
					: PeekToken<Tokens> extends TokenKey<"select" | "with">
						? SkipSelectList<SkipToken<Tokens>, Depth, true, false>
						: PeekToken<Tokens> extends TokenEot
							? [Tokens, HasSubquery]
							: SkipSelectList<SkipToken<Tokens>, Depth, HasSubquery, false>
				: PeekToken<Tokens> extends TokenKey<"from">
					? AfterDistinct extends true
						? SkipSelectList<SkipToken<Tokens>, Depth, HasSubquery, false>
						: [Tokens, HasSubquery]
					: PeekToken<Tokens> extends SelectListEnd
						? [Tokens, HasSubquery]
						: SkipSelectList<
								SkipToken<Tokens>,
								Depth,
								HasSubquery,
								PeekToken<Tokens> extends TokenKey<"distinct"> ? true : false
							>
