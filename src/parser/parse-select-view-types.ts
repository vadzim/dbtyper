import type { JsqlDatabaseShape, JsqlSelectStatementResult } from "../core/jsql-shapes.ts"
import type { SqlTypeShape } from "../core/sql-type-shape.ts"
import type { ExpressionParamsShape } from "./parse-expression-ast.ts"
import type { ScopeMap } from "./parser-scope.ts"
import type { RawSelectItem } from "./parse-select.ts"
import type { ResolveSelectList } from "./parse-select-resolve.ts"
import type { NamesDb, SelectItemNames } from "./parse-select-names.ts"
import type { OutputOrder } from "./parser-scope.ts"

/*
 * SQLT-84, #437: the select list of a SQLite CREATE VIEW without a column list may repeat an output name (written,
 * `select a || 1, a || 1`, or through `*`, `select *, *`); SQLite names the repeats `<name>:1` … (see
 * src/core/jsql-view-new-names.ts). The select's `returning` is keyed by name, so a repeat would share one type with
 * the column it repeats; `view_types` keeps each output column's own type, by position. Computed on that path only.
 */

/**
 * The type of each output column of `Items`, in order: each item resolved on its own (`*` gives its columns in its
 * names' order, another item its one column). `Single`: whether the whole list is one item (its naming). Tail-recursive.
 */
export type ViewItemTypes<
	Items extends readonly RawSelectItem[],
	Db extends JsqlDatabaseShape,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape,
	FromScope extends ScopeMap,
	Single extends boolean,
	Acc extends readonly SqlTypeShape[] = [],
	Before extends readonly 1[] = [],
> = Before["length"] extends Items["length"]
	? { view_types: Acc }
	: ViewItemTypes<
			Items,
			Db,
			Scope,
			Params,
			FromScope,
			Single,
			[...Acc, ...ItemTypes<[Items[Before["length"]]], Db, Scope, Params, FromScope, Single>],
			[...Before, 1]
		>

type ItemTypes<
	H extends readonly [RawSelectItem],
	Db extends JsqlDatabaseShape,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape,
	FromScope extends ScopeMap,
	Single extends boolean,
> =
	ResolveSelectList<H, Db, Scope, Params, FromScope> extends { returning: infer R }
		? SelectItemNames<H, Scope, Single, [], false, NamesDb<Db, H>, [], FromScope> extends infer N extends
				readonly string[]
			? N extends readonly [string]
				? [R[keyof R] & SqlTypeShape] // one column: its name may differ alone (`?column?`), its type does not
				: { [J in keyof N]: R[N[J] & keyof R] & SqlTypeShape }
			: []
		: []

/** #441: each output column's own type, by position (`view_types`), when the select does not keep them already. */
export type PositionalTypes<Sel extends JsqlSelectStatementResult> = Sel extends { view_types: readonly SqlTypeShape[] }
	? {}
	: OutputOrder<Sel> extends infer O extends readonly string[]
		? { view_types: { [I in keyof O]: Sel["returning"][O[I] & keyof Sel["returning"]] } }
		: {}

/**
 * SCHEMA-17, #315: what each output column of the view's select reads, by position (the column list and SQLite's
 * folding rename the columns, not their places); a select without `lineage` (a set operation) or with a `lineage`
 * of another length has none.
 */
export type PositionalReads<Sel> = Sel extends {
	order: infer O extends readonly string[]
	lineage: infer L extends readonly unknown[]
}
	? L["length"] extends O["length"]
		? L
		: []
	: []

/** SQLT-84: what each output column follows (`never`: nothing), by position, like {@link PositionalReads}. */
export type PositionalFollow<Sel> = Sel extends {
	order: infer O extends readonly string[]
	follow: infer F extends readonly unknown[]
}
	? F["length"] extends O["length"]
		? F
		: []
	: []
