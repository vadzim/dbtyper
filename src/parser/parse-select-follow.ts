import type { DialectFact } from "../core/dialect.ts"
import type { StarRef } from "../core/jsql-view-follow.ts"
import type { ScalarIdentParts } from "./parse-expression-ast.ts"
import type { ScopeEntry, ScopeEntryForQualifiedName, ScopeMap, VisibleColumnsOf } from "./parser-scope.ts"
import type { RawSelectItem } from "./parse-select.ts"
import type { ScopeEntryOfSingle } from "./parse-select-returning.ts"
import type { ColumnRefEntry, EntryData, LastPart, NamesIn } from "./parse-select-names.ts"

/**
 * SQLT-84: in the SELECT of a CREATE VIEW of a dialect whose views follow their tables (`viewsFollowTables`, SQLite),
 * per output column in output order, what SQLite rewrites or re-expands in the view's SQL (the `follow` of src/core/jsql-view-follow.ts):
 * a column a `*` or `t.*` gives, or a bare column reference without an alias (`never`: neither). `{}` elsewhere, and
 * when a `*` has no known column order.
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
 * A table's column through `*`: the table, nullable on the optional side of an outer join; a view's column: what it
 * follows in that view (SQLite re-expands the view's `*` too). A CTE or a subquery: nothing (not followed).
 */
type StarColumnFollow<Db, E, C> = E extends { schema: infer S extends string; table: infer T extends string }
	? EntryData<Db, E> extends infer Data
		? Data extends { kind: "table" }
			? StarRef<`${S}.${T}`, E extends { optional: object } ? true : false>
			: Data extends { kind: "view"; follow: infer F }
				? C extends keyof F
					? F[C] extends { star: infer St; nullable: infer N }
						? StarRef<St, E extends { optional: object } ? true : N>
						: F[C]
					: never
				: never
		: never
	: never

/** A bare reference to a table's column (`name`, `u.name`): SQLite renames it in the view's SQL. A view's: no. */
type NamedFollow<Db, E, C extends string> = E extends { schema: infer S extends string; table: infer T extends string }
	? EntryData<Db, E> extends { kind: "table" }
		? `${S}.${T}.${C}`
		: never
	: never
