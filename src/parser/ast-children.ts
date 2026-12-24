/**
 * The one generic walk over a parsed expression (`ScalarExprAst` and the objects inside it: CASE arms, ORDER BY
 * terms, window specifications). The type-level rules that search an expression (an aggregate call, a `grouping` call,
 * a column outside the GROUP BY keys) step from a node to its children with {@link AstChildren}, so a new AST kind is
 * walked by every rule without a new arm (MOD-2: one walker, not one per-kind chain per rule).
 */

/** The fields of a node that hold no sub-expression (`sel` / `sub`: a subquery is another query level). */
export type AstLeafKeys =
	"kind" | "parts" | "name" | "raw" | "value" | "op" | "written" | "type_parts" | "sel" | "sub" | PlaceKeys

/** The fields of a name node that say where it is written (#384, #426, `AstCol`). */
type PlaceKeys = "at" | "pos"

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

/**
 * #384: `T` with the place of every name in it widened to `string | null`, so that two trees of the same expression written
 * at two places compare equal (a GROUP BY key and a select item, SEL-28). A subquery is kept as it is.
 */
export type WithoutPlaces<T> = T extends readonly unknown[]
	? { [I in keyof T]: WithoutPlaces<T[I]> }
	: T extends { kind: "select" }
		? T
		: T extends object
			? { [K in keyof T]: K extends PlaceKeys ? string | null : WithoutPlaces<T[K]> }
			: T
