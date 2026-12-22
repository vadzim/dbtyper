import type { ParamItemNames } from "./parse-select-names.ts"
import type { JsqlDatabaseShape, JsqlSelectStatementResult } from "../core/jsql-shapes.ts"
import type { FormatError, Errors, DbtyperErrorShape } from "../dbtyper-error.ts"
import type { ExpressionParamsShape, ScalarExprAst, ScalarIdentParts } from "./parse-expression-ast.ts"
import type { ResolveExpressionAST } from "./resolve-expression.ts"
import type { NameErrorAt, ReadParam, UnknownQualifiedStar } from "./resolve-expression-ident.ts"
import type { ScopeEntry, ScopeEntryForQualifiedName, ScopeMap, RowidResultKey } from "./parser-scope.ts"
import type { SqlTypeShape } from "../core/sql-type-shape.ts"
import type { FirstDuplicateName } from "./set-operation-types.ts"
import type { ItemAs, RawSelectItem } from "./parse-select.ts"
import type { OutNameFromParts, ScopeEntryOfSingle, SingleAliasScope } from "./parse-select-returning.ts"
import type { ItemUserTypes, AllUserTypes, AstUserTypes, FromItemReads } from "./parse-select-user-types.ts"
import type { SelectLineage } from "./parse-select-lineage.ts"
import type { DuplicateOutputColumnError, ScalarItemNeedsAliasError } from "./expression-place.ts"
import type {
	KeyDb,
	NamesDb,
	StarColumns,
	StarNames,
	ColumnRefKey,
	IsSingleItem,
	IsPositionalSelect,
	PositionalName,
	UniqueOutName,
	SelectItemNames,
} from "./parse-select-names.ts"

/** SEL-6: 3401, with the hint to name each item's columns when the FROM has more than one item (not for `select *` with no FROM). */
type StarNeedsSingleFrom<FromScope extends ScopeMap> = FormatError<
	Errors["SELECT_STAR_REQUIRES_A_SINGLE_FROM_TABLE"],
	[[keyof FromScope] extends [never] ? "" : "; name the columns of each FROM item instead, e.g. `u.*, o.col`"]
>

/**
 * SEL-6: a bare `*` is resolved against the FROM items of this query level only (never the outer
 * scope of a subquery) and must see exactly one of them.
 */
export type ResolveSelectListFrom<
	Items extends readonly RawSelectItem[],
	Db extends JsqlDatabaseShape,
	FromScope extends ScopeMap,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape,
> = Items extends readonly [{ kind: "star" }]
	? SingleAliasScope<FromScope> extends true
		? ScopeEntryOfSingle<FromScope> extends infer E extends ScopeEntry
			? WithViewUserTypes<
					{
						kind: "select"
						returning: StarColumns<KeyDb<Db>, E>
						order: StarNames<Db, E>
					},
					Items,
					Db,
					FromScope,
					FromScope
				>
			: StarNeedsSingleFrom<FromScope>
		: StarNeedsSingleFrom<FromScope>
	: ResolveSelectList<Items, Db, Scope, Params, FromScope> extends infer Res
		? Res extends DbtyperErrorShape
			? Res
			: Res extends JsqlSelectStatementResult
				? SelectItemNames<
						Items,
						Scope,
						IsSingleItem<Items>,
						[],
						IsPositionalSelect<Db>,
						NamesDb<Db, Items>,
						[],
						FromScope
					> extends infer Names extends readonly string[]
					? IsPositionalSelect<Db> extends true
						? // #166, #248: matched by position (INSERT … SELECT, a later set-operation arm), a repeated name is fine
							WithViewUserTypes<
								Res & { order: Names } & LiteralItemAsts<Items, Names> & ParamItemNames<Items, Names>,
								Items,
								Db,
								FromScope,
								Scope
							>
						: FirstDuplicateName<Names> extends infer Dup
							? [Dup] extends [never]
								? WithViewUserTypes<Res & { order: Names }, Items, Db, FromScope, Scope>
								: DuplicateOutputColumnError<Items, Names, Dup>
							: never
					: never
				: never
		: never

/**
 * #243: in a positional SELECT, the string literal items by output name (`literal_asts`), so `INSERT … SELECT 'x'`
 * checks an enum label like VALUES does; `{}` when there are none. #281: keyed by the names the list already has
 * (`Names`, by position), so the two cannot drift apart.
 */
type LiteralItemAsts<Items extends readonly RawSelectItem[], Names extends readonly string[]> = {
	[
		K in keyof Items & `${number}` as Items[K] extends { kind: "expr"; ast: { kind: "string" } }
			? K extends keyof Names
				? Names[K]
				: never
			: never
	]: Items[K] extends { ast: infer A } ? A : never
} extends infer M
	? [keyof M] extends [never]
		? {}
		: { literal_asts: M }
	: never

/**
 * #207 (item 1): in the SELECT of a CREATE VIEW (`pendingView`), the domain and composite types (`schema.name`) the
 * select list reads: a column of one (the table's `user_types`), any column of a view that has one, `*` and `alias.*`
 * over them, a subquery's. The view keeps them as its `user_types` (keyed by the type itself), so DROP DOMAIN | TYPE
 * … CASCADE drops it as PostgreSQL does; and what each output column reads (`lineage`, SCHEMA-17, #315). Other queries
 * never compute this.
 */
type WithViewUserTypes<
	Res,
	Items extends readonly RawSelectItem[],
	Db,
	FromScope extends ScopeMap,
	Scope extends ScopeMap,
> = Db extends { pendingView: true }
	? ItemUserTypes<Items[number], Db, FromScope, Scope> | FromItemReads<Db, FromScope> extends infer U extends string
		? [U] extends [never]
			? Res & SelectLineage<Items, Db, FromScope, Scope>
			: Res & { user_types: { [K in U]: K } } & SelectLineage<Items, Db, FromScope, Scope>
		: Res
	: Res

/**
 * #210: the user types an expression of another clause (WHERE, HAVING, GROUP BY, JOIN ON) reads, in the SELECT of a
 * CREATE VIEW only: `null` (no `pendingView`, or none read) or `{ viewTypes }`. It travels in the slot where the clause
 * parser put its `null` (no error), and {@link AddViewReads} adds it to the select's `user_types`.
 */
export type ViewReads<Db, Ast, Scope extends ScopeMap> = Db extends { pendingView: true }
	? [AstUserTypes<Ast, Db, Scope>] extends [never]
		? null
		: { viewTypes: AstUserTypes<Ast, Db, Scope> }
	: null

/** `Res` with the user types a clause read (`ViewReads`) added to its `user_types`. */
export type AddViewReads<Res, W> = W extends { viewTypes: infer U extends string }
	? Res & { user_types: { [K in U]: K } }
	: Res

/** The union of two `ViewReads` results. */
export type MergeViewReads<A, B> = A extends { viewTypes: infer U1 extends string }
	? B extends { viewTypes: infer U2 extends string }
		? { viewTypes: U1 | U2 }
		: A
	: B

/** The reads of the JOIN … ON conditions, kept by {@link WithJoinReads} as a hidden scope entry. */
type JoinReadsKey = "__view_reads__"

/** `Scope` with the user types `W` (`ViewReads`) read by a JOIN … ON condition added to its hidden entry. */
export type WithJoinReads<Scope extends ScopeMap, W> = W extends { viewTypes: infer U extends string }
	? {
			[K in keyof Scope | JoinReadsKey]: K extends JoinReadsKey
				? {
						schema: "__cte__"
						table: "__subquery__"
						columns: {}
						user_types: { [T in U | AllUserTypes<Scope[JoinReadsKey & keyof Scope]>]: T }
					}
				: Scope[K & keyof Scope]
		}
	: Scope

/** `Res` with the user types the JOIN … ON conditions of `Scope` read. */
export type AddJoinReads<Res, Db, Scope extends ScopeMap> = Db extends { pendingView: true }
	? JoinReadsKey extends keyof Scope
		? AddViewReads<Res, { viewTypes: AllUserTypes<Scope[JoinReadsKey]> }>
		: Res
	: Res

/**
 * The select-list accumulator is a union of `[name, type]` entries (a bare `*` adds one entry per column), turned into
 * the result record once at the end. Merging a record per item rebuilt the whole record each time, so a long list cost
 * quadratic time (#105, DECISIONS.md); a union only grows by its new member. A duplicate name (an error, CORE-11) would
 * give a union of types, but the duplicate check rejects the list before the record is used.
 */
type SelectEntry = readonly [string, SqlTypeShape]

type RecordEntries<R extends Record<string, SqlTypeShape>> = {
	[K in keyof R & string]: readonly [K, R[K]]
}[keyof R & string]

type EntriesToRecord<E extends SelectEntry> = { [P in E as P[0]]: P[1] }

export type ResolveSelectList<
	Items extends readonly RawSelectItem[],
	Db extends JsqlDatabaseShape,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape,
	FromScope extends ScopeMap = Scope,
> = ResolveSelectListAcc<Items, Db, Scope, Params, never, [], FromScope>

type LookupSelectParam<Params extends ExpressionParamsShape, Name extends string> = Name extends keyof Params
	? ReadParam<Params[Name]> extends infer S
		? S extends DbtyperErrorShape
			? S // PARAM-14: the usage probe
			: S extends SqlTypeShape
				? { sql: S }
				: never
		: never
	: FormatError<Errors["UNKNOWN_QUERY_PARAMETER"], [Name]>

/** Bound parameter `:name` in the SELECT list — types come from `Params`. */
type ParamSelectOut<As, P extends string, Sql extends SqlTypeShape> = As extends string
	? { out: As; sql: Sql }
	: { out: P; sql: Sql }

export type OutNameFromExprAst<
	Ast extends ScalarExprAst,
	As,
	Single extends boolean,
	Scope extends ScopeMap,
	Pos extends string = never,
	Db = null,
> = As extends string
	? As
	: FigureColname<Ast, Scope, Db> extends infer N extends string
		? N extends "?column?"
			? Single extends true
				? "?column?"
				: [Pos] extends [never]
					? "__invalid_select_expr_alias__"
					: Pos
			: N
		: never

/**
 * SEL-7 (spec 370157e, #293): the name PostgreSQL gives an unaliased item (parse_target.c FigureColnameInternal), or
 * `?column?` when it gives none.
 */
type FigureColname<Ast extends ScalarExprAst, Scope extends ScopeMap, Db> = Ast extends {
	kind: "col"
	parts: infer P extends ScalarIdentParts
}
	? // SQLT-67, #151: a column is keyed by its declared name, as the drivers return it
		RowidResultKey<P, Scope, ColumnRefKey<Db, Scope, P, OutNameFromParts<P, undefined>>>
	: Ast extends { kind: "function_call" | "window_function"; name: infer N extends string }
		? Lowercase<N> // SEL-8: a function call (aggregate included) by the function name
		: Ast extends { kind: "pg_cast" | "sql_cast"; expr: infer Inner extends ScalarExprAst }
			? FigureColname<Inner, Scope, Db> // EXPR-24: after the cast operand (`id::uuid` -> `id`); SEL-Q11 A
			: Ast extends { kind: keyof NamedExprKinds }
				? NamedExprKinds[Ast["kind"]]
				: Ast extends { kind: "scalar_subquery"; sel: { returning: infer R } }
					? keyof R & string // its single output column
					: Ast extends { kind: "case_searched" | "case_simple"; else_: infer E }
						? E extends ScalarExprAst
							? FigureColname<E, Scope, Db> extends infer En extends string
								? En extends "?column?"
									? "case"
									: En
								: never
							: "case"
						: "?column?"

/** SEL-7: expressions PostgreSQL names by their keyword. */
type NamedExprKinds = {
	exists_subquery: "exists"
	array_ctor: "array"
	array_subquery: "array"
	row: "row"
}

/**
 * What one item adds to the entries: `{ add: entries }`, or the error that ends the list. The loop below hands it each
 * item as a type argument, like {@link SelectItemNames} (an item is never inferred from inside the loop).
 */
type ResolveItem<
	H,
	Db extends JsqlDatabaseShape,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape,
	Items extends readonly RawSelectItem[],
	Sqls extends SelectEntry,
	Before extends readonly 1[],
	FromScope extends ScopeMap,
> = H extends { kind: "star" }
	? // SEL-46: a bare `*` reads the FROM items of this level only, wherever it stands in the list
		SingleAliasScope<FromScope> extends true
		? ScopeEntryOfSingle<FromScope> extends infer E extends ScopeEntry
			? ResolveSelectListAcc<
					Items,
					Db,
					Scope,
					Params,
					Sqls | RecordEntries<StarColumns<KeyDb<Db>, E>>,
					[...Before, 1],
					FromScope
				>
			: StarNeedsSingleFrom<FromScope>
		: StarNeedsSingleFrom<FromScope>
	: H extends { kind: "expr"; ast: infer Ast extends ScalarExprAst }
		? Ast extends {
				kind: "qualified_table_star"
				schema: infer Sch extends string
				table: infer Tab extends string
				at: infer At
			}
			? ScopeEntryForQualifiedName<Scope, Sch, Tab> extends infer E // #389: `never` (none) would distribute away
				? [E] extends [never]
					? UnknownQualifiedStar<`${Sch}.${Tab}`, At>
					: E extends ScopeEntry
						? ResolveSelectListAcc<
								Items,
								Db,
								Scope,
								Params,
								Sqls | RecordEntries<StarColumns<KeyDb<Db>, E>>,
								[...Before, 1],
								FromScope
							>
						: UnknownQualifiedStar<`${Sch}.${Tab}`, At>
				: never
			: Ast extends { kind: "alias_table_star"; alias: infer Al extends string; at: infer At }
				? Al extends keyof Scope
					? Scope[Al] extends infer E extends ScopeEntry
						? ResolveSelectListAcc<
								Items,
								Db,
								Scope,
								Params,
								Sqls | RecordEntries<StarColumns<KeyDb<Db>, E>>,
								[...Before, 1],
								FromScope
							>
						: NameErrorAt<FormatError<Errors["UNKNOWN_ALIAS_IN_SELECT_STAR"], []>, At, 3>
					: NameErrorAt<FormatError<Errors["UNKNOWN_ALIAS_IN_SELECT_STAR"], []>, At, 3>
				: ResolveExpressionAST<Ast, Db, Scope, Params> extends infer Ev
					? Ev extends DbtyperErrorShape
						? Ev
						: Ev extends SqlTypeShape
							? OutNameFromExprAst<
									Ast,
									ItemAs<H>,
									IsSingleItem<Items>,
									Scope,
									PositionalName<IsPositionalSelect<Db>, Before>,
									KeyDb<Db>
								> extends infer O extends string
								? O extends "__invalid_select_expr_alias__"
									? ScalarItemNeedsAliasError<Ast>
									: IsPositionalSelect<Db> extends true
										? ResolveSelectListAcc<
												Items,
												Db,
												Scope,
												Params,
												Sqls | [UniqueOutName<O, Sqls[0], true, Before>, Ev],
												[...Before, 1],
												FromScope
											>
										: ResolveSelectListAcc<
												Items,
												Db,
												Scope,
												Params,
												Sqls | [O, Ev],
												[...Before, 1],
												FromScope
											>
								: never
							: never
					: never
		: H extends { kind: "param"; param: infer P extends string; as?: infer As }
			? ResolveParamItem<P, As, Params, H extends { at: infer At } ? At : null> extends infer PR
				? PR extends { add: infer Add extends SelectEntry }
					? ResolveSelectListAcc<Items, Db, Scope, Params, Sqls | Add, [...Before, 1], FromScope>
					: PR
				: never
			: never

type ResolveParamItem<P extends string, As, Params extends ExpressionParamsShape, At> =
	LookupSelectParam<Params, P> extends infer PV
		? PV extends DbtyperErrorShape
			? NameErrorAt<PV, At, 1> // #389: 2400 at the parameter (the item's `at`, as `AstParam`'s)
			: PV extends { sql: infer SqlP extends SqlTypeShape }
				? ParamSelectOut<As, P, SqlP> extends {
						out: infer O extends string
						sql: infer Sql extends SqlTypeShape
					}
					? { add: [O, Sql] }
					: never
				: never
		: never

type ResolveSelectListAcc<
	Items extends readonly RawSelectItem[],
	Db extends JsqlDatabaseShape,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape,
	Sqls extends SelectEntry,
	Before extends readonly 1[],
	FromScope extends ScopeMap,
> = Before["length"] extends Items["length"]
	? { kind: "select"; returning: EntriesToRecord<Sqls> }
	: ResolveItem<Items[Before["length"]], Db, Scope, Params, Items, Sqls, Before, FromScope>
