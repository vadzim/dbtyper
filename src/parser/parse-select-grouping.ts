import type { ScalarExprAst } from "./parse-expression.ts"

/**
 * PGT-52: `grouping(e, …)` in the select list of a grouped SELECT needs every argument to be a GROUP BY key. The general
 * grouped rule (SEL-28) already rejects a call with a column that is not one; when it does, an item that holds a
 * `grouping` call gets 3419 (GROUPING_ARGUMENT_NOT_GROUP_KEY) instead of the general error. Read on that failure path
 * only, so a query that is fine pays nothing.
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
export type HasGroupingCall<Ast extends ScalarExprAst> = [GroupingArgsIn<Ast>] extends [never] ? false : true
