import type { JsqlDatabaseShape } from "../core/jsql-shapes.ts"
import type { SqlJson, SqlTypeShape } from "../core/sql-type-shape.ts"
import type { DbtyperErrorShape } from "../dbtyper-error.ts"
import type { ExpressionParamsShape, ScalarExprAst } from "./parse-expression-ast.ts"
import type { ScopeEntry, ScopeMap, VisibleColumnsOf } from "./parser-scope.ts"
import type { ResolveExpressionAST } from "./resolve-expression.ts"
import type { SqlJsonType } from "./resolve-json.ts"

/**
 * Composite values inside JSON-building calls (JSON-6, JSON-7). A whole row or a `ROW(…)` is no SQL value of its own in
 * dbtyper (SEL-11, #252), so it is read only as an argument of a call whose catalog row is of kind `json` or
 * `json-aggregate`, and only after the argument has failed to resolve as an expression (`Err`): a call without JSON, or
 * a valid argument, never gets here (JSON-16). The row's JSON type is an object type in the `arg` of a `json` shape.
 */

/**
 * The shape of an argument of a JSON call (the caller tests the call's row) that is no plain expression: `u` or `u.*` naming a FROM item (JSON-6), or
 * `ROW(a, b)` (JSON-7); `Err` otherwise.
 */
export type JsonRowArg<
	Ast,
	Err,
	Db extends JsqlDatabaseShape,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape,
> = Ast extends { kind: "alias_table_star"; alias: infer A extends string }
	? WholeRowOf<Db, Scope, A, Err>
	: Ast extends { kind: "col"; parts: readonly [infer A extends string] }
		? WholeRowOf<Db, Scope, A, Err>
		: Ast extends { kind: "row"; items: infer Items extends readonly ScalarExprAst[] }
			? RowCtorOf<Items, Db, Scope, Params>
			: Err

/**
 * JSON-6: the FROM item `A` as an object: one key per visible column (as `A.*` gives them), each its JSON type
 * (JSON-1) with its nullability in the query; the row itself is `| null` on the optional side of an outer join.
 */
type WholeRowOf<Db, Scope extends ScopeMap, A extends string, Err> = A extends keyof Scope
	? Scope[A] extends infer E extends ScopeEntry
		? E["schema"] extends "__cte__" // a CTE definition that is no FROM item
			? Err
			: E extends { optional: { columns: infer O extends Record<string, SqlTypeShape> } }
				? SqlJson<"json", { [C in keyof VisibleColumnsOf<E>]: SqlJsonType<Db, O[C & keyof O]> }, true>
				: SqlJson<
						"json",
						{ [C in keyof VisibleColumnsOf<E>]: SqlJsonType<Db, VisibleColumnsOf<E>[C] & SqlTypeShape> },
						false
					>
		: Err
	: Err

/** JSON-7: `ROW(a, b, …)` → `{ f1: A; f2: B; … }`, the keys PostgreSQL gives an anonymous record. */
type RowCtorOf<
	Items extends readonly ScalarExprAst[],
	Db extends JsqlDatabaseShape,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape,
	Count extends readonly 1[] = [],
	Acc = {},
> = Items extends readonly [infer H extends ScalarExprAst, ...infer T extends readonly ScalarExprAst[]]
	? ResolveExpressionAST<H, Db, Scope, Params> extends infer R
		? R extends DbtyperErrorShape
			? R
			: R extends SqlTypeShape
				? RowCtorOf<
						T,
						Db,
						Scope,
						Params,
						[...Count, 1],
						Acc & { [K in `f${[...Count, 1]["length"]}`]: SqlJsonType<Db, R, H> }
					>
				: never
		: never
	: SqlJson<"json", { [P in keyof Acc]: Acc[P] }, false>
