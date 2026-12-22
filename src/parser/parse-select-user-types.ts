import type { ScalarIdentParts } from "./parse-expression-ast.ts"
import type { ScopeEntry, ScopeEntryForQualifiedName, ScopeMap } from "./parser-scope.ts"
import type { ScopeEntryOfSingle } from "./parse-select-returning.ts"
import type { EntryData, ColumnRefEntry, LastPart } from "./parse-select-names.ts"
import type { DialectFact } from "../core/dialect.ts"
import type { ArmsMark, ViewUse } from "../core/jsql-view-reads.ts"
import type { ViewColumns } from "../core/jsql-view-lineage.ts"
import type { ColumnTextMark } from "./parse-select-follow.ts"

/** The user types an item reads (distributes over a union of items). */
export type ItemUserTypes<H, Db, FromScope extends ScopeMap, Scope extends ScopeMap> = H extends { kind: "star" }
	? ScopeEntryOfSingle<FromScope> extends infer E extends ScopeEntry
		? AllUserTypes<EntryData<Db, E>>
		: never
	: H extends { kind: "expr"; ast: infer Ast }
		? Ast extends {
				kind: "qualified_table_star"
				schema: infer Sch extends string
				table: infer Tab extends string
			}
			? AllUserTypes<EntryData<Db, ScopeEntryForQualifiedName<Scope, Sch, Tab>>>
			: Ast extends { kind: "alias_table_star"; alias: infer Al extends string }
				? Al extends keyof Scope
					? AllUserTypes<EntryData<Db, Scope[Al]>>
					: never
				: AstUserTypes<Ast, Db, Scope>
		: never

/** Every user type of a relation (a table's columns, a view's or a subquery's types). */
export type AllUserTypes<Data> = Data extends { user_types: infer U } ? U[keyof U] & string : never

/** The user types an expression reads: its column references, and the subqueries in it (their own `user_types`). */
export type AstUserTypes<A, Db, Scope extends ScopeMap> = A extends {
	kind: "col"
	parts: infer P extends ScalarIdentParts
}
	? | ColumnUserType<EntryData<Db, ColumnRefEntry<Scope, P, LastPart<P>>>, LastPart<P>>
		| ColumnUse<Db, ColumnRefEntry<Scope, P, LastPart<P>>, LastPart<P>>
		| ColumnTextMark<Db, ColumnRefEntry<Scope, P, LastPart<P>>, P, A> // #426: where SQLite rewrites the name
	: A extends { kind: "select" }
		? SubqueryUserTypes<A>
		: A extends readonly (infer E)[]
			? AstUserTypes<E, Db, Scope>
			: A extends object
				? { [K in keyof A]: K extends "kind" ? never : AstUserTypes<A[K], Db, Scope> }[keyof A]
				: never

/**
 * The user type of column `Col` of a table (a domain or composite type by its `user_types`, an enum by its column type,
 * #214), or every one of a view, CTE or subquery (it may read it anywhere).
 */
type ColumnUserType<Data, Col extends string> = Data extends { kind: "view" } | { schema: "__subquery__" | "__cte__" }
	? AllUserTypes<Data>
	: Data extends { user_types: infer U }
		? Col extends keyof U
			? U[Col] & string
			: ColumnEnumType<Data, Col>
		: ColumnEnumType<Data, Col>

/** TYPE-18 for enums (#214): `schema.name` of an enum column (or an array of one), else `never`. */
type ColumnEnumType<Data, Col extends string> = Data extends { columns: infer Cols }
	? Col extends keyof Cols
		? EnumTypeName<Cols[Col]>
		: never
	: never

type EnumTypeName<C> = C extends { type: "enum"; arg: readonly [infer N extends string, infer S extends string] }
	? `${S}.${N}`
	: C extends { type: "array"; arg: infer E }
		? EnumTypeName<E>
		: never

/**
 * SQLT-86: a SQLite view's column references travel with its user types, marked {@link ViewUse} (SQLite has no user
 * types, so the channel that already visits every clause of a CREATE VIEW, its subqueries and CTEs carries them; the
 * view keeps them apart as `uses`, src/core/jsql-view-breaks.ts): `schema.table.column` of a table's column, and
 * `>schema.table.column` of a view's, CTE's or subquery's column SQLite names after that table column (a bare
 * reference or a `*` there, its `follow`), which a RENAME COLUMN renames under the view; and `schema.view.column` of
 * a view's column (#427: a view of that name created again without it fails the view).
 */
type ColumnUse<Db, E, Col extends string> =
	DialectFact<Db, "viewsFollowTables"> extends true
		? E extends { schema: "__subquery__" | "__cte__"; follow: infer F }
			? ThroughUse<F, Col>
			: E extends { schema: infer S extends string; table: infer T extends string }
				? EntryData<Db, E> extends infer Data
					? Data extends { kind: "table" }
						? `${ViewUse}${S}.${T}.${Col}`
						: Data extends { kind: "view"; view_columns: infer VC extends ViewColumns }
							? Col extends keyof VC
								? ThroughRef<VC[Col]["follow"], Col> | `${ViewUse}${S}.${T}.${Col}`
								: never
							: never
					: never
				: never
		: never

type ThroughUse<F, Col extends string> = Col extends keyof F ? ThroughRef<F[Col], Col> : never

type ThroughRef<R, Col extends string> = R extends `${infer Ref}`
	? `${ViewUse}>${Ref}`
	: R extends { star: infer St extends string }
		? `${ViewUse}>${St}.${Col}`
		: never

/**
 * SQLT-86, #419: the user types of a CTE's or subquery's select `Res`, with the mark of its set operation's arms
 * (`ArmsMark`, src/core/jsql-view-reads.ts), which the view's `arms` gets; only a SQLite CREATE VIEW has `arms`.
 */
export type SubqueryUserTypes<Res> =
	AllUserTypes<Res> | (Res extends { arms: infer A extends readonly unknown[] } ? ArmsMark<A> : never)

/**
 * SQLT-86, #419: in a SQLite CREATE VIEW, the marks of what the FROM items `FromScope` read whether or not the select
 * names their columns: `@schema.view` of a view, `%schema.table` of a table, and a CTE's or subquery's own marks of
 * views and arms. SQLite fails on such a view when a view it reads fails (the views that one reads are looked up at the
 * read, jsql-view-reads.ts) or when one of them is dropped (#423); a table has its own prefix, so a read of the view
 * looks up none of them.
 */
export type FromItemReads<Db, FromScope extends ScopeMap> =
	DialectFact<Db, "viewsFollowTables"> extends true
		? {
				[K in keyof FromScope]: FromScope[K] extends { schema: "__subquery__" | "__cte__" }
					? Extract<AllUserTypes<FromScope[K]>, `${ViewUse}${"@" | "%" | "#" | "$"}${string}`>
					: FromScope[K] extends { schema: infer S extends string; table: infer T extends string }
						? EntryData<Db, FromScope[K]> extends { kind: "view" }
							? `${ViewUse}@${S}.${T}`
							: `${ViewUse}%${S}.${T}`
						: never
			}[keyof FromScope]
		: never
