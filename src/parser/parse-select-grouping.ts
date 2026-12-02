import type { FormatError, Errors } from "../dbtyper-error.ts"
import type { ScalarExprAst } from "./parse-expression.ts"
import type { RawSelectItem } from "./parse-select.ts"
import type { GroupKeysForCheck } from "./parse-select-grouped.ts"
import type { ExprValidInsideGroupedSelection } from "./parse-select-grouped-valid.ts"
import type { ScopeMap } from "./parser-scope.ts"

/**
 * PGT-52: `grouping(e, …)` in the select list of a grouped SELECT needs every argument to be a GROUP BY key. The general
 * grouped rule (SEL-28) already rejects a call with a column that is not one; when it does, an item that holds a
 * `grouping` call gets 3419 (GROUPING_ARGUMENT_NOT_GROUP_KEY) instead of the general error. Read on that failure path
 * only, so a query that is fine pays nothing.
 *
 * Placement: `grouping` outside a grouped SELECT's select list, HAVING and ORDER BY is 3419 too. The text of a SELECT is
 * tested once with `SkipToken<…, "mentions grouping">` (one template test); only a SELECT that names the word hands its clause
 * parsers a `GroupingContext`, so any other query pays a few instantiations (a walk of every select item up front
 * cost +1.6%). Not checked: a `grouping` call in JOIN ON, and in UPDATE / DELETE / ON CONFLICT conditions.
 */

/** The fields of a node that hold no sub-expression (a subquery is another query level, with its own GROUPING). */
type LeafKeys = "kind" | "parts" | "name" | "raw" | "value" | "op" | "written" | "type_parts" | "sel" | "sub"

/** The argument lists of the `grouping` calls inside `T` (a parsed expression; any node is an object). */
type GroupingArgsIn<T> = T extends {
	kind: "function_call"
	name: infer N extends string
	args: infer A extends readonly unknown[]
}
	? (Lowercase<N> extends "grouping" ? A : never) | GroupingArgsIn<A[number]>
	: T extends object
		? GroupingArgsIn<T[Exclude<keyof T, LeafKeys>]>
		: never

/** Does the expression contain a call of `grouping`. */
export type HasGroupingCall<Ast> = [GroupingArgsIn<Ast>] extends [never] ? false : true

type GroupingError = FormatError<Errors["GROUPING_ARGUMENT_NOT_GROUP_KEY"], []>

/**
 * What a clause parser needs to check `grouping` calls: the select items and the GROUP BY key expressions of the SELECT
 * (`null` keys: a clause where the call never stands, WHERE). Built only for a SELECT whose text names the word.
 */
export type GroupingContext = readonly [Items: readonly RawSelectItem[], Keys: readonly ScalarExprAst[] | null]

/**
 * PGT-52: the error of an expression of a clause that holds a `grouping` call: any call in a WHERE (`Ctx` keys `null`),
 * and in a HAVING / ORDER BY an argument that is no GROUP BY key (no keys: any call). `null` when it is fine, and for
 * a clause of a statement that names no `grouping` (`Ctx` is `null`).
 */
export type GroupingPlacementError<
	Db,
	Ast,
	Scope extends ScopeMap,
	Ctx extends GroupingContext | null,
> = Ctx extends GroupingContext
	? HasGroupingCall<Ast> extends false
		? null
		: Ctx extends readonly [infer Items extends readonly RawSelectItem[], infer Keys]
			? Keys extends readonly []
				? GroupingError
				: Keys extends readonly ScalarExprAst[]
					? GroupKeysForCheck<Db, Items, Scope, Keys> extends infer K extends readonly ScalarExprAst[]
						? false extends GroupingArgsValid<Db, Ast, K>
							? GroupingError
							: null
						: never
					: GroupingError
			: never
	: null

/** `true` / `false` per `grouping` argument: is it a GROUP BY key (SEL-28). */
type GroupingArgsValid<Db, Ast, Keys extends readonly ScalarExprAst[]> =
	GroupingArgsIn<Ast> extends infer L extends readonly unknown[]
		? L[number] extends infer A
			? A extends ScalarExprAst
				? ExprValidInsideGroupedSelection<Db, A, Keys, false>
				: never
			: never
		: never

/**
 * PGT-52: a select item with a `grouping` call in a SELECT without GROUP BY (even an aggregate one: no key exists) is
 * 3419. The caller asks first whether the text of the select names the word.
 */
export type UngroupedGroupingError<
	Items extends readonly RawSelectItem[],
	Meta extends { readonly have_explicit_group_by: boolean },
> = Meta["have_explicit_group_by"] extends true
	? null
	: true extends ItemHasGrouping<Items[number]>
		? GroupingError
		: null

type ItemHasGrouping<Item> = Item extends { kind: "expr"; ast: infer A extends ScalarExprAst }
	? HasGroupingCall<A>
	: false
