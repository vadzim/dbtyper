import type { ScalarIdentParts } from "./parse-expression-ast.ts"
import type { ScopeEntry, ScopeEntryForQualifiedName, ScopeMap } from "./parser-scope.ts"
import type { ScopeEntryOfSingle } from "./parse-select-returning.ts"
import type { EntryData, ColumnRefEntry, LastPart } from "./parse-select-names.ts"
import type { DialectFact } from "../core/dialect.ts"
import type {
	ArmsMarkOf,
	ColumnMark,
	SourceRank,
	SourceStep,
	SourceStepped,
	TableMark,
	ThroughMark,
	ViewReadMark,
} from "../core/jsql-view-reads.ts"
import type { ViewColumns } from "../core/jsql-view-lineage.ts"
import type { ColumnTextMark } from "./parse-select-follow.ts"

/**
 * The user types and marks an item reads (distributes over a union of items). What a CREATE VIEW's select reads is one
 * union: the user types (`schema.name` strings, #207) and the SQLite view marks (objects, `ViewMark` of
 * src/core/jsql-view-reads.ts, SQLT-86, #428); a select result and a CTE's or subquery's scope entry keep them apart,
 * as `user_types` and `view_marks` ({@link ReadsFields}).
 */
export type ItemUserTypes<H, Db, FromScope extends ScopeMap, Scope extends ScopeMap> = H extends { kind: "star" }
	? ScopeEntryOfSingle<FromScope> extends infer E extends ScopeEntry
		? AllReads<EntryData<Db, E>>
		: never
	: H extends { kind: "expr"; ast: infer Ast }
		? Ast extends {
				kind: "qualified_table_star"
				schema: infer Sch extends string
				table: infer Tab extends string
			}
			? AllReads<EntryData<Db, ScopeEntryForQualifiedName<Scope, Sch, Tab>>>
			: Ast extends { kind: "alias_table_star"; alias: infer Al extends string }
				? Al extends keyof Scope
					? AllReads<EntryData<Db, Scope[Al]>>
					: never
				: AstUserTypes<Ast, Db, Scope>
		: never

/** Every user type of a relation (a table's columns, a view's or a subquery's types). */
type AllUserTypes<Data> = Data extends { user_types: infer U } ? U[keyof U] & string : never

/** The SQLite view marks of a select result or of a CTE's or subquery's scope entry. */
export type MarksOf<Data> = Data extends { view_marks: infer M } ? M : never

/** Every user type and mark of a relation. */
export type AllReads<Data> = AllUserTypes<Data> | MarksOf<Data>

/**
 * The fields that keep the reads `U` (user types and marks, one union): `user_types` keyed by the type itself, so two
 * of them merge by intersection, and `view_marks`; `{}` for none.
 */
export type ReadsFields<U> = SplitReads<Extract<U, string>, Exclude<U, string>>

/** The fields of the user types `S` and the marks `M`, each split from the reads once. */
type SplitReads<S, M> = ([S] extends [never] ? {} : { user_types: { [K in S & string]: K } }) &
	([M] extends [never] ? {} : { view_marks: M })

/**
 * `Res` with the reads `U` added. The `user_types` merge by intersection; a union of marks does not, so `view_marks`
 * is rebuilt as one union when `Res` has it already.
 */
type WithReads<Res, U> = [U] extends [never] ? Res : AddReads<Res, Extract<U, string>, Exclude<U, string>>

type AddReads<Res, S, M> = [M] extends [never]
	? Res & SplitReads<S, never>
	: Res extends { view_marks: infer Old }
		? { [K in keyof Res]: K extends "view_marks" ? Old | M : Res[K] } & SplitReads<S, never>
		: Res & SplitReads<S, M>

/** The user types and marks an expression reads: its column references, and the subqueries in it (their own reads). */
type AstUserTypes<A, Db, Scope extends ScopeMap> = A extends {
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
	? AllReads<Data>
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
 * SQLT-86: the mark of a SQLite view's column reference (it travels with the user types, which visit every clause of a
 * CREATE VIEW, its subqueries and CTEs; the view keeps it as `uses`, src/core/jsql-view-breaks.ts): a table's column
 * ({@link ColumnMark}), or a view's, CTE's or subquery's column by the table column SQLite names it after (a bare
 * reference or a `*` there, its `follow`; {@link ThroughMark}), which a RENAME COLUMN renames under the view; and a
 * view's column itself, `schema.view.column` (#427: a view of that name created again without it fails the view).
 */
export type ColumnUse<Db, E, Col extends string> =
	DialectFact<Db, "viewsFollowTables"> extends true
		? E extends { schema: "__subquery__" | "__cte__"; follow: infer F }
			? ThroughUse<F, Col>
			: E extends { schema: infer S extends string; table: infer T extends string }
				? EntryData<Db, E> extends infer Data
					? Data extends { kind: "table" }
						? ColumnMark<`${S}.${T}.${Col}`>
						: Data extends { kind: "view"; view_columns: infer VC extends ViewColumns }
							? Col extends keyof VC
								? ThroughRef<VC[Col]["follow"], Col> | ColumnMark<`${S}.${T}.${Col}`>
								: never
							: never
					: never
				: never
		: never

type ThroughUse<F, Col extends string> = Col extends keyof F ? ThroughRef<F[Col], Col> : never

type ThroughRef<R, Col extends string> = R extends `${infer Ref}`
	? ThroughMark<Ref>
	: R extends { star: infer St extends string }
		? ThroughMark<`${St}.${Col}`>
		: never

/**
 * SQLT-86, #419: the reads of a CTE's or subquery's select `Res`, with the mark of its set operation's arms
 * (`ArmsMarkOf`, src/core/jsql-view-reads.ts), which the view's `arms` gets; only a SQLite CREATE VIEW has `arms`.
 */
export type SubqueryUserTypes<Res> = AllReads<Res> | (Res extends { arms: infer A } ? ArmsMarkOf<A> : never)

/**
 * SQLT-86, #419: in a SQLite CREATE VIEW, the marks of what the FROM items `FromScope` read whether or not the select
 * names their columns: a view ({@link ViewReadMark}), a table ({@link TableMark}), and a CTE's or subquery's own marks
 * of views, tables and arms. SQLite fails on such a view when a view it reads fails (the views that one reads are looked up at the
 * read, jsql-view-reads.ts) or when one of them is dropped (#423); a table has its own mark, so a read of the view
 * looks up none of them.
 */
export type FromItemReads<Db, FromScope extends ScopeMap> =
	DialectFact<Db, "viewsFollowTables"> extends true
		? {
				[K in keyof FromScope]: FromScope[K] extends { schema: "__subquery__" | "__cte__" }
					? Exclude<MarksOf<FromScope[K]>, ColumnMark<string> | ThroughMark<string>> extends infer M
						? FromScope[K] extends { schema: "__cte__" }
							? SourceStepped<M, [SourceRank["cte"], ""]> // #431: a CTE's own select, after the rest
							: M
						: never
					: FromScope[K] extends { schema: infer S extends string; table: infer T extends string }
						? EntryData<Db, FromScope[K]> extends { kind: "view" }
							? ViewReadMark<`${S}.${T}`>
							: TableMark<`${S}.${T}`>
						: never
			}[keyof FromScope]
		: never

/**
 * #210: the user types an expression of another clause (WHERE, HAVING, GROUP BY, JOIN ON) reads, in the SELECT of a
 * CREATE VIEW only: `null` (no `pendingView`, or none read) or `{ viewTypes }`. It travels in the slot where the clause
 * parser put its `null` (no error), and {@link AddViewReads} adds it to the select's `user_types` and `view_marks`.
 */
export type ViewReads<Db, Ast, Scope extends ScopeMap> = Db extends { pendingView: true }
	? [AstUserTypes<Ast, Db, Scope>] extends [never]
		? null
		: { viewTypes: AstUserTypes<Ast, Db, Scope> }
	: null

/** `Res` with the user types and marks a clause read (`ViewReads`) added to its `user_types` and `view_marks`. */
export type AddViewReads<Res, W> = W extends { viewTypes: infer U } ? WithReads<Res, U> : Res

/** The union of two `ViewReads` results. */
export type MergeViewReads<A, B> = A extends { viewTypes: infer U1 }
	? B extends { viewTypes: infer U2 }
		? { viewTypes: U1 | U2 }
		: A
	: B

/** The reads of the JOIN … ON conditions, kept by {@link WithJoinReads} as a hidden scope entry. */
type JoinReadsKey = "__view_reads__"

/**
 * `Scope` with the user types `W` (`ViewReads`) read by a JOIN … ON condition added to its hidden entry; `Step`: a
 * step in front of their source marks (#431: an ON condition's sources come after the select's others).
 */
export type WithJoinReads<Scope extends ScopeMap, W, Step extends SourceStep = never> = W extends { viewTypes: infer U }
	? {
			[K in keyof Scope | JoinReadsKey]: K extends JoinReadsKey
				? JoinReadsEntry<
						| ([Step] extends [never] ? U : SourceStepped<U, Step>)
						| AllReads<Scope[JoinReadsKey & keyof Scope]>
					>
				: Scope[K & keyof Scope]
		}
	: Scope

type JoinReadsEntry<U> = {
	schema: "__cte__"
	table: "__subquery__"
	columns: {}
} & ReadsFields<U> extends infer E extends ScopeEntry
	? E
	: never

/** `Res` with the user types the JOIN … ON conditions of `Scope` read. */
export type AddJoinReads<Res, Db, Scope extends ScopeMap> = Db extends { pendingView: true }
	? JoinReadsKey extends keyof Scope
		? AddViewReads<Res, { viewTypes: AllReads<Scope[JoinReadsKey]> }>
		: Res
	: Res
