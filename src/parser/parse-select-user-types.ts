import type { ScalarIdentParts } from "./parse-expression.ts"
import type { ScopeEntry, ScopeMap } from "./parser-scope.ts"
import type { ScopeEntryOfSingle } from "./parse-select-returning.ts"
import type { ScopeEntryForQualifiedName } from "./parse-select-resolve.ts"
import type { EntryData, ColumnRefEntry } from "./parse-select-names.ts"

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
	? ColumnUserType<EntryData<Db, ColumnRefEntry<Scope, P, LastPart<P>>>, LastPart<P>>
	: A extends { kind: "select" }
		? AllUserTypes<A>
		: A extends readonly (infer E)[]
			? AstUserTypes<E, Db, Scope>
			: A extends object
				? { [K in keyof A]: K extends "kind" ? never : AstUserTypes<A[K], Db, Scope> }[keyof A]
				: never

type LastPart<P extends ScalarIdentParts> = P extends readonly [...unknown[], infer L extends string] ? L : never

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
