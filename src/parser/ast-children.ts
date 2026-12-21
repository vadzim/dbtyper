/**
 * The one generic walk over a parsed expression (`ScalarExprAst` and the objects inside it: CASE arms, ORDER BY
 * terms, window specifications). The type-level rules that search an expression (an aggregate call, a `grouping` call,
 * a column outside the GROUP BY keys) step from a node to its children with {@link AstChildren}, so a new AST kind is
 * walked by every rule without a new arm (MOD-2: one walker, not one per-kind chain per rule).
 */

/** The fields of a node that hold no sub-expression (`sel` / `sub`: a subquery is another query level). */
type AstLeafKeys = "kind" | "parts" | "name" | "raw" | "value" | "op" | "written" | "type_parts" | "sel" | "sub"

/**
 * The children of a node: the elements of a list, the sub-expression fields of an object, `never` for a scalar. A
 * subquery result (`kind: "select"`, the right side of `= ANY (select …)`) has none: it is another query level.
 */
export type AstChildren<T> = T extends readonly unknown[]
	? T[number]
	: T extends { kind: "select" }
		? never
		: T extends object
			? T[Exclude<keyof T, AstLeafKeys>]
			: never
