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
import type { ItemUserTypes, FromItemReads, ReadsFields } from "./parse-select-user-types.ts"
import type { SelectLineage } from "./parse-select-lineage.ts"
import type { ViewItemTypes } from "./parse-select-view-types.ts"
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
								: Db extends { viewOwnNames: true }
									? // SQLT-84, #437: a SQLite view's own select list may repeat a name
										WithViewUserTypes<
											Res & { order: Names } & ViewItemTypes<
													Items,
													Db,
													Scope,
													Params,
													FromScope,
													IsSingleItem<Items>
												>,
											Items,
											Db,
											FromScope,
											Scope
										>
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
 * over them, a subquery's; in SQLite the marks of SQLT-86 instead (`view_marks`, #428). The view keeps the types as
 * its `user_types` (keyed by the type itself), so DROP DOMAIN | TYPE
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
	? ItemUserTypes<Items[number], Db, FromScope, Scope> | FromItemReads<Db, FromScope> extends infer U
		? Res & ReadsFields<U> & SelectLineage<Items, Db, FromScope, Scope>
		: Res
	: Res

/**
 * The select-list accumulator is a union of `[name, type]` entries (a bare `*` adds one entry per column), turned into
 * the result record once at the end. Merging a record per item rebuilt the whole record each time, so a long list cost
 * quadratic time (#105); a union only grows by its new member. A duplicate name (an error, CORE-11) would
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
> = ResolveItem<Items[0], Db, Scope, Params, Items, never, [], FromScope>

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
 * SEL-7 (#293): the name PostgreSQL gives an unaliased item (parse_target.c FigureColnameInternal), or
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
 * The loop over the items: `H` is item `Before["length"]`, handed in as a type argument (never inferred inside the
 * loop). One alias per item: TypeScript allows 1,000 tail-recursive alias steps, so a 500-item list (LIM-1) fits (#464).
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
> = Before["length"] extends Items["length"]
	? { kind: "select"; returning: EntriesToRecord<Sqls> }
	: H extends { kind: "star" }
		? // SEL-46: a bare `*` reads the FROM items of this level only, wherever it stands in the list
			SingleAliasScope<FromScope> extends true
			? ScopeEntryOfSingle<FromScope> extends infer E extends ScopeEntry
				? ResolveItem<
						Items[[...Before, 1]["length"]],
						Db,
						Scope,
						Params,
						Items,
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
							? ResolveItem<
									Items[[...Before, 1]["length"]],
									Db,
									Scope,
									Params,
									Items,
									Sqls | RecordEntries<StarColumns<KeyDb<Db>, E>>,
									[...Before, 1],
									FromScope
								>
							: UnknownQualifiedStar<`${Sch}.${Tab}`, At>
					: never
				: Ast extends { kind: "alias_table_star"; alias: infer Al extends string; at: infer At }
					? Al extends keyof Scope
						? Scope[Al] extends infer E extends ScopeEntry
							? ResolveItem<
									Items[[...Before, 1]["length"]],
									Db,
									Scope,
									Params,
									Items,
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
											? ResolveItem<
													Items[[...Before, 1]["length"]],
													Db,
													Scope,
													Params,
													Items,
													Sqls | [UniqueOutName<O, Sqls[0], true, Before>, Ev],
													[...Before, 1],
													FromScope
												>
											: ResolveItem<
													Items[[...Before, 1]["length"]],
													Db,
													Scope,
													Params,
													Items,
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
						? ResolveItem<
								Items[[...Before, 1]["length"]],
								Db,
								Scope,
								Params,
								Items,
								Sqls | Add,
								[...Before, 1],
								FromScope
							>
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
