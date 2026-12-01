import type { JsqlDatabaseShape } from "../core/jsql-shapes.ts"
import type { ParserMonad } from "../lexer/parser-monad.ts"
import type { FormatError, Errors, DbtyperErrorShape } from "../dbtyper-error.ts"
import type { EmptyExpressionParams, ExpressionParamsShape, ParseExpressionAST } from "./parse-expression.ts"
import type { ExprEnvOf } from "./parse-expression-ast.ts"
import type { ResolveExpressionAST } from "./resolve-expression.ts"
import type { ConditionProbeOr, IsConditionType } from "./resolve-operators.ts"
import type { WithErrorClause } from "./resolve-column-ref.ts"
import type { ViewReads } from "./parse-select-resolve.ts"
import type { ScopeMap } from "./parser-scope.ts"
import type { SkipFailedExpression } from "./skip-statement.ts"
import type { SqlTypeShape } from "../core/sql-type-shape.ts"
import type { NarrowTargets } from "./narrow-not-null.ts"

/**
 * WHERE predicate: tuple `[rest, error | null]` (not monad-registered; use from statement parsers). With `Narrow`, a
 * valid condition gives `[rest, { reads, targets }]`, `targets` the columns it proves non-null (CORE-24, `NarrowTargets`;
 * read them with `ReadsOf` and `TargetsOf`).
 */
export type ParseWhereExpression<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape = EmptyExpressionParams,
	Clause extends string = "WHERE",
	Narrow extends boolean = false,
> =
	ParseExpressionAST<Tokens, ExprEnvOf<Db, Params, Scope>> extends [
		infer Rw extends ParserMonad,
		infer Ast,
		infer _UpdatedEnv,
	]
		? Ast extends DbtyperErrorShape
			? SkipFailedExpression<Rw, Ast>
			: ResolveExpressionAST<Ast, Db, Scope, Params> extends infer R
				? R extends DbtyperErrorShape
					? SkipFailedExpression<Rw, WithErrorClause<R, Clause>>
					: R extends SqlTypeShape
						? IsConditionType<Db, R> extends true
							? Narrow extends true
								? [Rw, { reads: ViewReads<Db, Ast, Scope>; targets: [NarrowTargets<Ast>] }]
								: [Rw, ViewReads<Db, Ast, Scope>] // null, but a CREATE VIEW's types read (#210)
							: SkipFailedExpression<
									Rw,
									// CORE-6 (#164): a parameter as the whole condition is a boolean
									ConditionProbeOr<
										Db,
										R,
										FormatError<Errors["EXPRESSION_MUST_BE_BOOLEAN"], [R["type"]]>
									>
								>
						: SkipFailedExpression<Rw, FormatError<Errors["EXPRESSION_MUST_BE_BOOLEAN"], ["unknown"]>>
				: never
		: never
