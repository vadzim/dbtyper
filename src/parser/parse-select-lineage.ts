import type { OptionalRead, StarViewRead, UntrackedRead } from "../core/jsql-view-lineage.ts"
import type { DialectFact } from "../core/dialect.ts"
import type { FunctionCatalogOf } from "./declared-functions.ts"
import type { IsNonNullAggregateCall } from "./function-catalog.ts"
import type { ScalarIdentParts } from "./parse-expression-ast.ts"
import type {
	HiddenColumnsOf,
	ScopeEntry,
	ScopeEntryForQualifiedName,
	ScopeMap,
	VisibleColumnsOf,
} from "./parser-scope.ts"
import type { RawSelectItem } from "./parse-select.ts"
import type { ScopeEntryOfSingle } from "./parse-select-returning.ts"
import type { ColumnRefEntry, EntryData, LastPart, NamesIn } from "./parse-select-names.ts"
import type { SelectFollow } from "./parse-select-follow.ts"

/**
 * SCHEMA-17, #315: in the SELECT of a CREATE VIEW (`pendingView`), what each output column reads, in output order
 * (`lineage`, see src/core/jsql-view-lineage.ts); a `*` whose column order is not known gives none. Only the select
 * list counts: WHERE, JOIN ON and HAVING can only narrow a column, so a read there never makes the view wider.
 * `count(…)` and `EXISTS` read nothing (never NULL). SQLT-84: and what SQLite renames or re-expands (`follow`).
 */
export type SelectLineage<
	Items extends readonly RawSelectItem[],
	Db,
	FromScope extends ScopeMap,
	Scope extends ScopeMap,
> = Db extends { pendingView: true }
	? ItemsReads<Items, Db, FromScope, Scope> extends infer L extends readonly unknown[]
		? { lineage: L } & SelectFollow<Items, Db, FromScope, Scope>
		: {}
	: {}

/** The reads of the items from `Acc["length"]` on, one entry per output column; `null` when a `*` is not aligned. */
type ItemsReads<
	Items extends readonly RawSelectItem[],
	Db,
	FromScope extends ScopeMap,
	Scope extends ScopeMap,
	Acc extends readonly unknown[] = [],
	I extends readonly 1[] = [],
> = I["length"] extends Items["length"]
	? Acc
	: ItemReads<Items[I["length"]], Db, FromScope, Scope> extends infer R extends readonly unknown[]
		? ItemsReads<Items, Db, FromScope, Scope, [...Acc, ...R], [...I, 1]>
		: null

/** The reads of one item, one entry per output column it gives (`null`: a `*` of unknown order). */
type ItemReads<H, Db, FromScope extends ScopeMap, Scope extends ScopeMap> = H extends { kind: "star" }
	? StarReads<Db, ScopeEntryOfSingle<FromScope>, FromScope>
	: H extends { kind: "expr"; ast: infer Ast }
		? Ast extends {
				kind: "qualified_table_star"
				schema: infer Sch extends string
				table: infer Tab extends string
			}
			? StarReads<Db, ScopeEntryForQualifiedName<Scope, Sch, Tab>, Scope>
			: Ast extends { kind: "alias_table_star"; alias: infer Al extends string }
				? Al extends keyof Scope
					? StarReads<Db, Scope[Al], Scope>
					: null
				: [AstReads<Ast, Db, Scope>]
		: [never]

/** The reads of `*` / `alias.*` over `E`, in the order `StarNames` gives its columns. */
type StarReads<Db, E, Scope extends ScopeMap> = E extends ScopeEntry
	? EntryData<Db, E> extends { order: infer O extends readonly string[] }
		? string[] extends O
			? null
			: ColumnsReads<Db, E, NamesIn<O, keyof VisibleColumnsOf<E>>, Scope, StarOverView<Db, E>>
		: null
	: null

/** #431: a SQLite `*` over a view gives {@link StarViewRead}, so the view's columns come again when it is created again. */
type StarOverView<Db, E> =
	DialectFact<Db, "viewsFollowTables"> extends true
		? E extends { schema: infer S extends string; table: infer T extends string }
			? EntryData<Db, E> extends { kind: "view" }
				? StarViewRead<`${S}.${T}`>
				: never
			: never
		: never

type ColumnsReads<Db, E, Cols extends readonly string[], Scope extends ScopeMap, Star> = {
	[I in keyof Cols]: ColumnReads<Db, E, Cols[I], Scope> | Star
}

/**
 * What a column `C` of the scope entry `E` reads: a table's column itself, a view's column its lineage; a CTE, a
 * subquery, a FROM function: untracked. A merged `JOIN … USING` column (CORE-9) reads the hidden copies too.
 */
type ColumnReads<Db, E, C extends string, Scope extends ScopeMap> =
	| EntryColumnReads<Db, E, C>
	| {
			[K in keyof Scope]: C extends HiddenColumnsOf<Scope[K]> ? EntryColumnReads<Db, Scope[K], C> : never
	  }[keyof Scope]

type EntryColumnReads<Db, E, C extends string> = [E] extends [never]
	? UntrackedRead
	: E extends { schema: infer S extends string; table: infer T extends string }
		? EntryData<Db, E> extends infer Data
			? Data extends { kind: "table" }
				? `${S}.${T}.${C}` | OptionalSide<Db, E, `${S}.${T}`>
				: Data extends { kind: "view" }
					? // the view's own column too: replacing the view widens the readers (JsqlDbWidenViews)
						| `${S}.${T}.${C}`
						| OptionalSide<Db, E, `${S}.${T}`>
						| (Data extends { view_columns: infer VC }
								? C extends keyof VC
									? VC[C] extends { reads: infer R }
										? R & string
										: UntrackedRead
									: UntrackedRead
								: UntrackedRead)
					: UntrackedRead
			: UntrackedRead
		: UntrackedRead

/** #431: {@link OptionalRead} of a SQLite source `Tab` on the optional side of an outer join (`E`). */
type OptionalSide<Db, E, Tab extends string> = E extends { optional: object }
	? DialectFact<Db, "viewsFollowTables"> extends true
		? OptionalRead<Tab>
		: never
	: never

/** What an expression reads: its column references, and the select lists of the subqueries in it. */
type AstReads<A, Db, Scope extends ScopeMap> = A extends { kind: "col"; parts: infer P extends ScalarIdentParts }
	? LastPart<P> extends infer C extends string
		? ColumnReads<Db, ColumnRefEntry<Scope, P, C>, C, Scope>
		: never
	: A extends { kind: "exists_subquery" }
		? never
		: A extends { kind: "function_call"; name: infer N extends string; args: infer Args extends readonly unknown[] }
			? IsNonNullAggregateCall<FunctionCatalogOf<Db>, Lowercase<N>, Args["length"]> extends true // #400: not the name `count`
				? never
				: AstChildReads<A, Db, Scope>
			: A extends { kind: "select" }
				? A extends { lineage: infer L extends readonly unknown[] }
					? L[number] & string
					: UntrackedRead
				: AstChildReads<A, Db, Scope>

type AstChildReads<A, Db, Scope extends ScopeMap> = A extends readonly (infer E)[]
	? AstReads<E, Db, Scope>
	: A extends object
		? { [K in keyof A]: K extends "kind" ? never : AstReads<A[K], Db, Scope> }[keyof A]
		: never
