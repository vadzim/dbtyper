import type { JsqlDatabaseShape } from "../core/jsql-shapes.ts"
import type { SqlTypeShape, SqlUnknown } from "../core/sql-type-shape.ts"
import type { DbtyperErrorShape } from "../dbtyper-error.ts"
import type { EmptyExpressionParams, ExpressionParamsShape, ScalarExprAst } from "./parse-expression-ast.ts"
import type { ScopeMap } from "./parser-scope.ts"
import type { ResolveExpressionAST } from "./resolve-expression.ts"
import type { JsonRowArg } from "./resolve-json-rows.ts"

/** The argument lists of a call for resolve-function.ts: each argument resolved as an expression (`*` is unknown). */

/**
 * {@link ResolveFunctionArgsList} for the arguments of a JSON call, tried when the plain list gave an error: an
 * argument that does not resolve as an expression may be a whole row (`u`, `u.*`, JSON-6) or `ROW(…)` (JSON-7). A
 * separate copy, entered after an error only: a parameter on the shared one would split its cache by function
 * name, and no other call may pay for JSON (JSON-16).
 */
export type ResolveJsonArgsList<
	Args extends readonly (ScalarExprAst | { kind: "star" })[],
	Db extends JsqlDatabaseShape,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape = EmptyExpressionParams,
	Acc extends readonly SqlTypeShape[] = [],
> = Args extends readonly [infer First, ...infer Rest extends readonly (ScalarExprAst | { kind: "star" })[]]
	? First extends { kind: "star" }
		? ResolveJsonArgsList<Rest, Db, Scope, Params, readonly [...Acc, SqlUnknown]>
		: First extends ScalarExprAst
			? ResolveExpressionAST<First, Db, Scope, Params> extends infer Res
				? Res extends DbtyperErrorShape
					? JsonRowArg<First, Res, Db, Scope, Params> extends infer Arg
						? Arg extends DbtyperErrorShape
							? Arg
							: Arg extends SqlTypeShape
								? ResolveJsonArgsList<Rest, Db, Scope, Params, readonly [...Acc, Arg]>
								: never
						: never
					: Res extends SqlTypeShape
						? ResolveJsonArgsList<Rest, Db, Scope, Params, readonly [...Acc, Res]>
						: never
				: never
			: never
	: Acc

export type ResolveFunctionArgsList<
	Args extends readonly (ScalarExprAst | { kind: "star" })[],
	Db extends JsqlDatabaseShape,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape = EmptyExpressionParams,
	Acc extends readonly SqlTypeShape[] = [],
> = Args extends readonly [infer First, ...infer Rest extends readonly (ScalarExprAst | { kind: "star" })[]]
	? First extends { kind: "star" }
		? ResolveFunctionArgsList<Rest, Db, Scope, Params, readonly [...Acc, SqlUnknown]>
		: First extends ScalarExprAst
			? ResolveExpressionAST<First, Db, Scope, Params> extends infer Res
				? Res extends DbtyperErrorShape
					? Res
					: Res extends SqlTypeShape
						? ResolveFunctionArgsList<Rest, Db, Scope, Params, readonly [...Acc, Res]>
						: never
				: never
			: never
	: Acc

export type ArgsTupleContainsStar<Args extends readonly (ScalarExprAst | { kind: "star" })[]> = Args extends readonly [
	infer Head,
	...infer Tail extends readonly (ScalarExprAst | { kind: "star" })[],
]
	? Head extends { kind: "star" }
		? true
		: ArgsTupleContainsStar<Tail>
	: false
