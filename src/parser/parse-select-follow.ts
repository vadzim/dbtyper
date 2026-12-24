import type { DbDialectSyntax, DialectFact } from "../core/dialect.ts"
import type { JsqlDatabaseShape } from "../core/jsql-shapes.ts"
import type { JsqlDbSetProp } from "../core/jsql-utils.ts"
import type { ExprRef, StarRef, SubRef, ViewColumns } from "../core/jsql-view-lineage.ts"
import type { AnyNameMark, NameMark, TextSegments } from "../core/jsql-view-text.ts"
import type { FromEntries } from "../core/type-utils.ts"
import type { ScalarIdentParts } from "./parse-expression-ast.ts"
import type { ColumnMark, SourceMark, SourceRank, TableMark } from "../core/jsql-view-reads.ts"
import type {
	ScopeEntry,
	ScopeEntryForQualifiedName,
	ScopeMap,
	VisibleColumnsOf,
	WithScopeEntry,
} from "./parser-scope.ts"
import type { RawSelectItem } from "./parse-select.ts"
import type { ScopeEntryOfSingle } from "./parse-select-returning.ts"
import type { ColumnRefEntry, EntryData, LastPart, NamesIn } from "./parse-select-names.ts"
import type { WithJoinReads } from "./parse-select-user-types.ts"

/**
 * SQLT-84: in the SELECT of a CREATE VIEW of a dialect whose views follow their tables (`viewsFollowTables`, SQLite),
 * per output column in output order, what SQLite rewrites or re-expands in the view's SQL (the `follow` of src/core/jsql-view-follow.ts):
 * a column a `*` or `t.*` gives, a bare column reference without an alias, or an expression named by its text that
 * names table columns (#408; `never`: none of them). `{}` elsewhere, and when a `*` has no known column order. A
 * CTE's or subquery's select keeps its own (`follow` of its scope entry, {@link EntryFollow}), which a `*` over it
 * passes on; a set operation keeps the first arm's (parse-select-set-op.ts).
 */
export type SelectFollow<
	Items extends readonly RawSelectItem[],
	Db,
	FromScope extends ScopeMap,
	Scope extends ScopeMap,
> =
	DialectFact<Db, "viewsFollowTables"> extends true
		? ItemsFollow<Items, Db, FromScope, Scope> extends infer F extends readonly unknown[]
			? { follow: F }
			: {}
		: {}

/** One entry per output column of the items from `I["length"]` on; `null` when a `*` is not aligned. */
type ItemsFollow<
	Items extends readonly RawSelectItem[],
	Db,
	FromScope extends ScopeMap,
	Scope extends ScopeMap,
	Acc extends readonly unknown[] = [],
	I extends readonly 1[] = [],
> = I["length"] extends Items["length"]
	? Acc
	: ItemFollow<Items[I["length"]], Db, FromScope, Scope> extends infer R extends readonly unknown[]
		? ItemsFollow<Items, Db, FromScope, Scope, [...Acc, ...R], [...I, 1]>
		: null

type ItemFollow<H, Db, FromScope extends ScopeMap, Scope extends ScopeMap> = H extends { kind: "star" }
	? StarFollow<Db, ScopeEntryOfSingle<FromScope>>
	: H extends { kind: "expr"; ast: infer Ast }
		? Ast extends {
				kind: "qualified_table_star"
				schema: infer Sch extends string
				table: infer Tab extends string
			}
			? StarFollow<Db, ScopeEntryForQualifiedName<Scope, Sch, Tab>>
			: Ast extends { kind: "alias_table_star"; alias: infer Al extends string }
				? Al extends keyof Scope
					? StarFollow<Db, Scope[Al]>
					: null
				: H extends { as: string }
					? [never] // an alias keeps the name (`select name as name`)
					: Ast extends { kind: "col"; parts: infer P extends ScalarIdentParts }
						? [NamedFollow<Db, ColumnRefEntry<Scope, P, LastPart<P> & string>, LastPart<P> & string>]
						: H extends { key: string }
							? [ExprFollow<ExprTableRefs<Ast, Db, Scope>, H, Db>]
							: [never]
		: [never]

/** The columns a `*` over `E` gives, in the order `StarReads` (parse-select-lineage.ts) gives them. */
type StarFollow<Db, E> = E extends ScopeEntry
	? EntryData<Db, E> extends { order: infer O extends readonly string[] }
		? string[] extends O
			? null
			: ColumnsFollow<Db, E, NamesIn<O, keyof VisibleColumnsOf<E>>>
		: null
	: null

/** `Cols` a type parameter, so the mapped type keeps the tuple. */
type ColumnsFollow<Db, E, Cols extends readonly string[]> = { [I in keyof Cols]: StarColumnFollow<Db, E, Cols[I]> }

/**
 * A table's column through `*`: the table, nullable on the optional side of an outer join; a view's, a CTE's or a
 * subquery's column: what it follows there (SQLite re-expands their `*` too, and renames in their SQL).
 */
type StarColumnFollow<Db, E, C> = E extends { follow: infer F }
	? PassedFollow<F, C, E>
	: E extends { schema: infer S extends string; table: infer T extends string }
		? EntryData<Db, E> extends infer Data
			? Data extends { kind: "table" }
				? StarRef<`${S}.${T}`, E extends { optional: object } ? true : false>
				: Data extends { kind: "view"; view_columns: infer VC extends ViewColumns }
					? C extends keyof VC
						? PassedRef<VC[C]["follow"], E>
						: never
					: never
			: never
		: never

type PassedFollow<F, C, E> = C extends keyof F ? PassedRef<F[C], E> : never

/** A follow ref through `E` (`null`, a view column that follows nothing: `never`). */
type PassedRef<R, E> = R extends { star: infer St; nullable: infer N }
	? StarRef<St, E extends { optional: object } ? true : N>
	: R extends null
		? never
		: R

/**
 * #408: the table columns an expression names (`never`: none); #421: a subquery in it gives the table columns it
 * names anywhere (its `uses` marks), as SQLite rewrites them in the text too (`(select a from t)` → `(select z from
 * t)`). #423: those are marked {@link SubRef}, and each table a subquery reads gives `~schema.table.` (no column), so
 * RENAME TO finds `(select count(*) from t)`. #426: and the {@link NameMark} of each name that SQLite rewrites, the
 * expression's own and its subqueries' (they travel with the subquery's user types).
 */
type ExprTableRefs<A, Db, Scope extends ScopeMap> = A extends { kind: "col"; parts: infer P extends ScalarIdentParts }
	? ColumnRefEntry<Scope, P, LastPart<P> & string> extends infer E
		? NamedFollow<Db, E, LastPart<P> & string> | ColumnTextMark<Db, E, P, A>
		: never
	: A extends { kind: "select" }
		? SubqueryRefs<A>
		: A extends readonly (infer E)[]
			? ExprTableRefs<E, Db, Scope>
			: A extends object
				? { [K in keyof A]: K extends "kind" ? never : ExprTableRefs<A[K], Db, Scope> }[keyof A]
				: never

type SubqueryRefs<Sel> = Sel extends { view_marks: infer M }
	? M extends ColumnMark<infer R>
		? `${SubRef}${R}`
		: M extends TableMark<infer Tab>
			? `${SubRef}${Tab}.`
			: M extends AnyNameMark
				? M
				: never
	: never

/** #426: the refs, and the expression's text as segments at the names its marks place (`H`: the item). */
type ExprFollow<Refs, H, Db> = [Exclude<Refs, AnyNameMark>] extends [never]
	? never
	: ExprRef<Exclude<Refs, AnyNameMark>, ItemText<Extract<Refs, AnyNameMark>, H, Db>>

type ItemText<Marks, H, Db> = H extends { key: infer K extends string; keyAt: infer F extends string }
	? TextSegments<Marks, K, F, DbDialectSyntax<Db>>
	: H extends { key: infer K extends string }
		? [K]
		: []

/**
 * SQLT-84, #426: in the SELECT of a CREATE VIEW, the database the select is parsed against: `pendingView`, and where
 * views follow their tables (SQLite) `viewFrom`, the view's text from the select on (`Tok`: its first token), so
 * that the names in it keep their place (`NamePos`, {@link NameMark}); and `viewOwnNames` where the select list may
 * repeat an output name: on SQLite always (SQLT-84, #437: CORE-11 does not apply to a SQLite CREATE VIEW), in both
 * dialects when a column list (`Cols`) names the columns (CORE-11, #441).
 */
export type ViewQueryDb<Db extends JsqlDatabaseShape, Tok, Cols> =
	DialectFact<Db, "viewsFollowTables"> extends true
		? Tok extends { from: infer F extends string }
			? JsqlDbSetProp<JsqlDbSetProp<Db, "pendingView", true>, "viewFrom", F> & { viewOwnNames: true }
			: JsqlDbSetProp<Db, "pendingView", true>
		: Cols extends readonly string[]
			? JsqlDbSetProp<Db, "pendingView", true> & { viewOwnNames: true }
			: JsqlDbSetProp<Db, "pendingView", true>

/**
 * #426: the {@link NameMark} of a column reference `A` (parts `P`, its place `pos`, src/parser/parse-ident-chain.ts)
 * that resolved to the scope entry `E`: only a table's column (SQLite renames no column of a view, a CTE or a
 * subquery in the text).
 */
export type ColumnTextMark<Db, E, P extends ScalarIdentParts, A> = A extends { pos: infer F extends string }
	? E extends { schema: infer S extends string; table: infer T extends string }
		? EntryData<Db, E> extends { kind: "table" }
			? NameMark<ColumnKind<P, E extends { aliased: true } ? never : T>, `${S}.${T}`, LastPart<P> & string, F>
			: never
		: never
	: never

/**
 * A qualifier that is the table's own name is rewritten by RENAME TO; an alias is not, also one spelled like the table
 * (#430: `T` is `never` for an aliased FROM item).
 */
type ColumnKind<P, T> = P extends readonly [string]
	? "1"
	: P extends readonly [infer Q, string]
		? Q extends T
			? "2t"
			: "2"
		: "3"

/**
 * The scope with the FROM table entry `E` under `Key`. In a SQLite view (SQLT-84, #426) also the table's name as a
 * {@link NameMark} (its name token `Tok`, its `from`) kept with the JOIN conditions' reads, and (SQLT-86, #431) as a
 * {@link SourceMark} at that place; and (#430) an entry with an alias (`Alias`) says so (`aliased`), so that a
 * qualifier spelled like the table (`from t as t`) is read as the alias SQLite leaves alone at RENAME TO.
 */
export type WithTableText<
	Scope extends ScopeMap,
	Key extends string,
	E extends ScopeEntry & { schema: string; table: string },
	Db,
	Alias,
	Tok,
> = Db extends { viewFrom: string }
	? WithScopeEntry<Key, Alias extends string ? E & { aliased: true } : E, Scope> extends infer S extends ScopeMap
		? Tok extends { from: infer F extends string }
			? WithJoinReads<
					S,
					{
						viewTypes:
							| NameMark<"T", `${E["schema"]}.${E["table"]}`, "", F>
							| SourceMark<`${E["schema"]}.${E["table"]}`, [[SourceRank["from"], F]]>
					}
				>
			: S
		: never
	: WithScopeEntry<Key, E, Scope>

/**
 * SQLT-84: a CTE's or a subquery's `follow` (#408), keyed by its output names (`Order`, folded), from its select's
 * positional `follow`; none when the lengths differ (a column list renames it: SQLite renames nothing under it).
 */
export type EntryFollow<Order, Res> = Res extends { follow: infer F extends readonly unknown[] }
	? Order extends readonly string[]
		? F["length"] extends Order["length"]
			? FollowByName<Order, F> extends infer N
				? {} extends N
					? {}
					: { follow: N }
				: {}
			: {}
		: {}
	: {}

/** The `follow` keyed by the names `Order`, the columns that follow nothing left out (`{}`: none follows). */
type FollowByName<Order extends readonly string[], Follow extends readonly unknown[]> = {
	[I in keyof Order & `${number}`]: I extends keyof Follow
		? [Follow[I]] extends [never]
			? never
			: [Order[I], Follow[I]]
		: never
}[keyof Order & `${number}`] extends infer P extends readonly [PropertyKey, unknown]
	? FromEntries<P>
	: never

/** A bare reference to a table's column (`name`, `u.name`): SQLite renames it in the view's SQL. A view's: no. */
type NamedFollow<Db, E, C extends string> = E extends { schema: infer S extends string; table: infer T extends string }
	? EntryData<Db, E> extends { kind: "table" }
		? `${S}.${T}.${C}`
		: never
	: never
