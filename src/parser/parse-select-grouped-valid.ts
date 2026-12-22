import type { ScalarExprAst, ScalarIdentParts } from "./parse-expression-ast.ts"
import type { AstChildren } from "./ast-children.ts"
import type { KnownAggregateName } from "./parse-select-grouped-aggregate.ts"
import type { AstEqualsGroupKey, GroupKeySetContainsColParts } from "./parse-select-grouped.ts"

/**
 * SEL-28: may `Ast` stand in the select list (or HAVING, ORDER BY) of a grouped SELECT: every column it reads is a
 * GROUP BY key, part of a key expression, or inside an aggregate call. `InsideAgg`: `Ast` is an aggregate's argument.
 */
export type ExprValidInsideGroupedSelection<
	Db,
	Ast extends ScalarExprAst,
	GroupKeys extends readonly ScalarExprAst[],
	InsideAgg extends boolean,
> = InsideAgg extends true ? true : false extends NodeValid<Db, Ast, GroupKeys> ? false : true

/**
 * `false` for a node that reads an ungrouped column, `true` (or `never`, nothing to read) otherwise; a union over the
 * nodes of the tree. Any node equal to a key is valid as a whole; a column must be a key itself; an aggregate call
 * holds anything; every other node is valid when its children are ({@link AstChildren}: literals, parameters, `row`,
 * `= any (…)`, CASE, casts, operators; a subquery is another query level). A star (`u.*`) that is no key reads every
 * column, so it is not valid.
 */
type NodeValid<Db, T, Keys extends readonly ScalarExprAst[]> = T extends { kind: string }
	? AstEqualsGroupKey<T, Keys> extends true
		? true
		: NodeValidByKind<Db, T, Keys>
	: T extends object
		? NodeValid<Db, AstChildren<T>, Keys> // a list, a CASE arm, an ORDER BY term
		: true

type NodeValidByKind<Db, T, Keys extends readonly ScalarExprAst[]> = T extends {
	kind: "col"
	parts: infer P extends ScalarIdentParts
}
	? GroupKeySetContainsColParts<P, Keys>
	: T extends { kind: "alias_table_star" | "qualified_table_star" }
		? false
		: T extends {
					kind: "function_call" | "window_function" // FN-30: a window call's arguments, as a call's
					name: infer N extends string
					args: infer Args extends readonly unknown[]
			  }
			? KnownAggregateName<Db, N, Args> extends true
				? true
				: NodeValid<Db, Args, Keys>
			: NodeValid<Db, AstChildren<T>, Keys>
