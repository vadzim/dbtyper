import type { SqlComparisonClass } from "../core/comparison-classes.ts"
import type { JsqlDatabaseShape } from "../core/jsql-shapes.ts"
import type { SqlTypeShape } from "../core/sql-type-shape.ts"
import type { ExpressionParamsShape, ScalarExprAst } from "./parse-expression-ast.ts"
import type { ScopeMap } from "./parser-scope.ts"
import type { ResolveExpressionAST } from "./resolve-expression.ts"

/**
 * PGT-62 (#386): a row that lists several signatures of one argument count, `params: { overloads: [[…], […]] }`
 * (`ts_rank(tsvector, tsquery, integer)` and `ts_rank(real[], tsvector, tsquery)`, `ts_headline` with 3 arguments),
 * with `params` replaced by the first signature every typed argument fits (`null`: none does), so a parameter gets
 * the type of its position (CORE-6, (`RowArgType`, function-catalog.ts)). Any other row is returned as it is.
 */
export type RowWithPickedOverload<
	Row,
	Args extends readonly unknown[],
	Db extends JsqlDatabaseShape,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape,
> = Row extends readonly [
	infer R,
	infer N,
	infer K,
	infer A,
	{ overloads: infer O extends readonly (readonly SqlTypeShape[])[] },
	...infer Rest,
]
	? ArgShapes<Args, Db, Scope, Params> extends infer Shapes extends readonly unknown[]
		? [R, N, K, A, PickOverload<O, Shapes>, ...Rest]
		: never
	: Row

/** The resolved type of each argument (`unknown` for one that does not resolve to a type, which fits every signature). */
type ArgShapes<
	Args extends readonly unknown[],
	Db extends JsqlDatabaseShape,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape,
> = {
	[I in keyof Args]: Args[I] extends ScalarExprAst
		? ResolveExpressionAST<Args[I], Db, Scope, Params> extends infer R extends SqlTypeShape
			? R
			: unknown
		: unknown
}

type PickOverload<
	O extends readonly (readonly SqlTypeShape[])[],
	Shapes extends readonly unknown[],
> = O extends readonly [
	infer H extends readonly SqlTypeShape[],
	...infer T extends readonly (readonly SqlTypeShape[])[],
]
	? AllFit<H, Shapes> extends true
		? H
		: PickOverload<T, Shapes>
	: never

type AllFit<P extends readonly SqlTypeShape[], Shapes extends readonly unknown[]> = Shapes extends readonly [
	infer V,
	...infer VT,
]
	? P extends readonly [infer PH extends SqlTypeShape, ...infer PT extends readonly SqlTypeShape[]]
		? Fits<V, PH> extends true
			? AllFit<PT, VT>
			: false
		: false
	: true

/** An argument fits a parameter type when it is of it (a text type for `text`); a literal, NULL, a parameter or an unknown fits any. */
type Fits<V, P extends SqlTypeShape> = V extends SqlTypeShape
	? V extends { untyped: true }
		? true
		: V["type"] extends "null" | "unknown" | "param-probe" | "param-unused" | "param-read-probe"
			? true
			: P["type"] extends "array"
				? V extends { type: "array"; arg: infer VE extends SqlTypeShape }
					? Fits<VE, P["arg"] & SqlTypeShape>
					: false
				: P["type"] extends "text"
					? [SqlComparisonClass<V["type"]>] extends ["text"]
						? true
						: false
					: V["type"] extends P["type"]
						? true
						: false
	: true
