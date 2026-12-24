import type { JsqlDatabaseShape } from "../core/jsql-shapes.ts"
import type { PeekToken, SkipToken } from "../lexer/parser-monad.ts"
import type { TokenKey } from "../lexer/sql-lexer.ts"
import type { ParserMonad } from "../lexer/parser-monad.ts"
import type { FormatError, Errors, DbtyperErrorShape } from "../dbtyper-error.ts"
import type { ExprEnvOf, ExpressionParamsShape, ScalarExprAst } from "./parse-expression-ast.ts"
import type { ParseExpressionAST } from "./parse-expression.ts"
import type { ResolveExpressionAST } from "./resolve-expression.ts"
import type { ScopeMap } from "./parser-scope.ts"
import type { WithErrorClause } from "./resolve-column-ref.ts"
import type { SqlTypeShape } from "../core/sql-type-shape.ts"
import type { ConditionClauses, ParseWhereExpression } from "./parse-where-expression.ts"
import type { RawSelectItem } from "./parse-select.ts"
import type { ReadsOf, TargetsOf } from "./narrow-not-null.ts"
import type {
	GroupKeyOutputAlias,
	GroupingSetForm,
	GroupingSetInfo,
	GroupingSetsMeta,
	ParseGroupingSetForm,
} from "./parse-select-grouping-sets.ts"
import type { WithoutPlaces } from "./ast-children.ts"

export type SelectGroupClauseMeta = {
	readonly have_explicit_group_by: boolean
	readonly has_having_clause: boolean
	readonly group_key_asts: readonly ScalarExprAst[]
	/** CORE-24: the columns the HAVING after a GROUP BY proves non-null (`NarrowTargets`). */
	readonly having_targets?: unknown
	/** SEL-50: only when the GROUP BY has a grouping-set form (`GroupingSetsMeta`). */
	readonly grouping_sets?: { readonly nullable: readonly ScalarExprAst[]; readonly qualifying: boolean }
}

/**
 * SEL-50: what the grouping-set forms read so far tell (see `GroupingSetInfo`): the union of the keys every set
 * holds and whether no set is empty; `null` while the GROUP BY has plain keys only (their meta carries nothing).
 */
type SetsSoFar = { always: unknown; qual: boolean } | null

/**
 * The {@link SetsSoFar} after one more item; the plain keys before the first form are always there. CORE-30: the
 * sets of the whole are the cross product of the items' sets, so none is empty when one item has no empty set (a
 * plain key, `Qual` true): `region, cube (city)` qualifies.
 */
type SetsWith<S extends SetsSoFar, Acc extends readonly ScalarExprAst[], Always, Qual extends boolean> = S extends {
	always: infer A
	qual: infer Q
}
	? { always: A | Always; qual: Q extends true ? true : Qual }
	: { always: WithoutPlaces<Acc[number]> | Always; qual: Acc extends readonly [] ? Qual : true }

/** The HAVING targets of a group clause (`never` when none). */
export type HavingTargetsOf<Meta> = Meta extends { having_targets: infer T } ? T : never

type GroupByAstResolution<
	R1 extends ParserMonad,
	Ast extends ScalarExprAst,
	Acc extends readonly ScalarExprAst[],
	Db extends JsqlDatabaseShape,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape,
	Items extends readonly RawSelectItem[],
	S extends SetsSoFar,
> =
	ResolveExpressionAST<Ast, Db, Scope, Params> extends infer Rv
		? Rv extends DbtyperErrorShape
			? [GroupKeyOutputAlias<Items, Ast>] extends [never]
				? readonly [R1, { readonly error: WithErrorClause<Rv, "GROUP BY"> }]
				: GroupByNextTerm<R1, readonly [GroupKeyOutputAlias<Items, Ast>], Acc, Db, Scope, Params, Items, S>
			: Rv extends SqlTypeShape
				? GroupByNextTerm<R1, readonly [Ast], Acc, Db, Scope, Params, Items, S>
				: readonly [R1, { readonly error: never }]
		: never

/** After one GROUP BY item (`Keys`: its keys; `S`: the sets so far, a plain key updated in them once a form came). */
type GroupByNextTerm<
	R1 extends ParserMonad,
	Keys extends readonly ScalarExprAst[],
	Acc extends readonly ScalarExprAst[],
	Db extends JsqlDatabaseShape,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape,
	Items extends readonly RawSelectItem[],
	S extends SetsSoFar,
> = (S extends null ? null : SetsWith<S, Acc, WithoutPlaces<Keys[number]>, true>) extends infer S1 extends SetsSoFar
	? PeekToken<R1> extends TokenKey<",">
		? ParseGroupByTermsAcc<SkipToken<R1>, Db, Scope, Params, Items, readonly [...Acc, ...Keys], S1>
		: readonly [R1, { readonly keys: readonly [...Acc, ...Keys]; readonly sets: S1 }]
	: never

/** SEL-50: a grouping-set form as a GROUP BY item. */
type GroupBySetForm<
	Tokens extends ParserMonad,
	Form extends string,
	Db extends JsqlDatabaseShape,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape,
	Items extends readonly RawSelectItem[],
	Acc extends readonly ScalarExprAst[],
	S extends SetsSoFar,
> =
	ParseGroupingSetForm<Tokens, { db: Db; scope: Scope; params: Params; items: Items }, Form> extends readonly [
		infer R1 extends ParserMonad,
		infer E,
	]
		? E extends DbtyperErrorShape
			? readonly [R1, { readonly error: E }]
			: E extends GroupingSetInfo
				? PeekToken<R1> extends TokenKey<",">
					? ParseGroupByTermsAcc<
							SkipToken<R1>,
							Db,
							Scope,
							Params,
							Items,
							readonly [...Acc, ...E["keys"]],
							SetsWith<S, Acc, E["always"], E["qual"]>
						>
					: readonly [
							R1,
							{
								readonly keys: readonly [...Acc, ...E["keys"]]
								readonly sets: SetsWith<S, Acc, E["always"], E["qual"]>
							},
						]
				: never
		: never

type ParseGroupByTermsAcc<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape,
	Items extends readonly RawSelectItem[],
	Acc extends readonly ScalarExprAst[] = readonly [],
	S extends SetsSoFar = null,
> =
	GroupingSetForm<PeekToken<Tokens>, PeekToken<Tokens, "after">> extends infer Form extends string
		? [Form] extends [never]
			? ParseExpressionAST<Tokens, ExprEnvOf<Db, Params, Scope>> extends [
					infer R1 extends ParserMonad,
					infer Ast,
					infer _UpdatedEnv,
				]
				? Ast extends DbtyperErrorShape
					? readonly [R1, { readonly error: Ast }]
					: Ast extends ScalarExprAst
						? GroupByAstResolution<R1, Ast, Acc, Db, Scope, Params, Items, S>
						: readonly [R1, { readonly error: never }]
				: never
			: GroupBySetForm<Tokens, Form, Db, Scope, Params, Items, Acc, S>
		: never

/** After `GROUP BY expr[, …]`; optionally parse `HAVING`. */
type ParseOptionalHavingClauseAfterGroupTerms<
	R2 extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape,
	Gbs extends readonly ScalarExprAst[],
	Items extends readonly RawSelectItem[],
	G extends boolean,
> =
	PeekToken<R2> extends TokenKey<"having">
		? SkipToken<R2> extends infer Rh extends ParserMonad
			? ParseWhereExpression<
					Rh,
					Db,
					Scope,
					Params,
					ConditionClauses["HAVING"],
					G extends true ? readonly [Items, Gbs] : null
				> extends [infer Rhw extends ParserMonad, infer He]
				? He extends DbtyperErrorShape
					? readonly [
							Rhw,
							He,
							{
								have_explicit_group_by: false
								has_having_clause: false
								group_key_asts: readonly []
							},
						]
					: readonly [
							Rhw,
							ReadsOf<He>, // null, or a view's types it read (#210)
							{
								have_explicit_group_by: true
								has_having_clause: true
								group_key_asts: Gbs
								having_targets: TargetsOf<He> // CORE-24
							},
						]
				: never
			: never
		: readonly [
				R2,
				null,
				{
					have_explicit_group_by: true
					has_having_clause: false
					group_key_asts: Gbs
				},
			]

type ParseOptionalHavingWithoutGroupClause<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape,
	Items extends readonly RawSelectItem[],
	G extends boolean,
> =
	PeekToken<Tokens> extends TokenKey<"having">
		? SkipToken<Tokens> extends infer Rh extends ParserMonad
			? ParseWhereExpression<
					Rh,
					Db,
					Scope,
					Params,
					ConditionClauses["HAVING without GROUP BY"],
					G extends true ? readonly [Items, readonly []] : null
				> extends [infer Rhw extends ParserMonad, infer He]
				? He extends DbtyperErrorShape
					? readonly [
							Rhw,
							He,
							{
								have_explicit_group_by: false
								has_having_clause: false
								group_key_asts: readonly []
							},
						]
					: readonly [
							Rhw,
							He, // null, or a view's types it read (#210)
							{
								have_explicit_group_by: false
								has_having_clause: true
								group_key_asts: readonly []
							},
						]
				: never
			: never
		: readonly [
				Tokens,
				null,
				{
					have_explicit_group_by: false
					has_having_clause: false
					group_key_asts: readonly []
				},
			]

type EmptyGroupClauseMetaPlain = {
	have_explicit_group_by: false
	has_having_clause: false
	group_key_asts: readonly []
}

type ParseGroupTailAfterTerms<
	R2 extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape,
	Items extends readonly RawSelectItem[],
	G extends boolean,
	Outcome,
> = Outcome extends { readonly error: infer Ge extends DbtyperErrorShape }
	? readonly [R2, Ge, EmptyGroupClauseMetaPlain]
	: Outcome extends { readonly keys: infer Gbs extends readonly ScalarExprAst[]; readonly sets: infer S }
		? ParseOptionalHavingClauseAfterGroupTerms<R2, Db, Scope, Params, Gbs, Items, G> extends readonly [
				infer R3 extends ParserMonad,
				infer He,
				infer Meta extends SelectGroupClauseMeta,
			]
			? S extends { always: infer A; qual: infer Q extends boolean }
				? readonly [R3, He, Meta & { grouping_sets: GroupingSetsMeta<Gbs, A, Q> }]
				: readonly [R3, He, Meta]
			: never
		: never

export type ParseOptionalGroupHaving<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape,
	Items extends readonly RawSelectItem[] = readonly [],
	G extends boolean = false,
> =
	PeekToken<Tokens> extends TokenKey<"group">
		? SkipToken<Tokens> extends infer R0 extends ParserMonad
			? PeekToken<R0> extends TokenKey<"by">
				? SkipToken<R0> extends infer R1 extends ParserMonad
					? ParseGroupByTermsAcc<R1, Db, Scope, Params, Items> extends readonly [
							infer R2 extends ParserMonad,
							infer Outcome,
						]
						? ParseGroupTailAfterTerms<R2, Db, Scope, Params, Items, G, Outcome>
						: never
					: never
				: readonly [R0, FormatError<Errors["EXPECTED_BY_AFTER_GROUP"], []>, EmptyGroupClauseMetaPlain]
			: never
		: ParseOptionalHavingWithoutGroupClause<Tokens, Db, Scope, Params, Items, G>
