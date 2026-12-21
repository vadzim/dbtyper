import type { JsqlDatabaseShape } from "../core/jsql-shapes.ts"
import type { SqlBoolean } from "../core/sql-type-shape.ts"
import type { DbtyperErrorShape, Errors, FormatError } from "../dbtyper-error.ts"
import type { ExpressionParamsShape } from "./parse-expression.ts"
import type { AstMatch, AstString, ScalarExprAst } from "./parse-expression-ast.ts"
import type { ScopeMap } from "./parser-scope.ts"
import type { ResolveColumnRefValue } from "./resolve-column-ref.ts"
import type { ResolveExpressionAST } from "./resolve-expression.ts"

/**
 * SQLT-57…SQLT-61: what an FTS5 table gives an expression. Its columns are marked `fts5` and its table-name column
 * `fts5Table` (src/parser/parse-create-virtual-table.ts, src/parser/parser-scope.ts). The table-name column is read
 * here, unresolved: everywhere else a reference to it is 1926 (SQLT-60, src/parser/resolve-expression-ident.ts).
 */

/** The FTS5 column `Ast` names: `"table"` (the table-name column), `"column"`, or the error of the reference. */
type Fts5Operand<Ast, Db extends JsqlDatabaseShape, Scope extends ScopeMap> = Ast extends {
	kind: "col"
	parts: infer P extends readonly [string] | readonly [string, string] | readonly [string, string, string]
}
	? ResolveColumnRefValue<Db, Scope, P> extends infer V
		? V extends { sql: { fts5Table: string } }
			? "table"
			: V extends { sql: { fts5: true } }
				? "column"
				: V extends DbtyperErrorShape
					? V
					: null
		: never
	: null

type MatchError = FormatError<Errors["FTS5_MATCH_NEEDS_FTS5_TABLE"], []>

/**
 * SQLT-59: `x MATCH e` in a WHERE or ON condition, `x` the table-name column of an FTS5 table of FROM or one of its
 * columns: a boolean (SQLite: a non-null integer, DLCT-9). `e` is typed as the pattern of `'' LIKE e`, so a parameter
 * there is a `string`. Any other left side, or MATCH elsewhere, is 1923, as SQLite rejects it at run time.
 */
export type ResolveFts5MatchAst<
	Ast,
	Db extends JsqlDatabaseShape,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape,
> = Ast extends {
	kind: "fts5_match"
	expr: infer L
	pattern: infer P extends ScalarExprAst
	condition: infer C
}
	? C extends true
		? Fts5Operand<L, Db, Scope> extends infer Op
			? Op extends "table" | "column"
				? ResolveExpressionAST<AstMatch<"like", AstString<"">, P, false>, Db, Scope, Params> extends infer R
					? R extends DbtyperErrorShape
						? R
						: SqlBoolean
					: never
				: Op extends DbtyperErrorShape
					? Op
					: MatchError
			: never
		: MatchError
	: never

/**
 * SQLT-61: the arguments of an auxiliary function (`bm25`, `highlight`, `snippet`: a catalog row whose `args` start
 * with `"fts5-table"`, src/parser/sqlite-functions.ts): the first must be the table-name column of an FTS5 table of
 * FROM (1924); it is then replaced by a text literal, so the catalog resolver checks the rest as for any function.
 * Every other call gets its arguments back unchanged (one test of the row).
 */
export type Fts5AuxArgs<
	Row,
	Args extends readonly unknown[],
	Db extends JsqlDatabaseShape,
	Scope extends ScopeMap,
	Name extends string,
> = Row extends readonly [unknown, unknown, unknown, unknown, unknown, readonly ["fts5-table", ...unknown[]]]
	? Args extends readonly [infer First, ...infer Rest]
		? Fts5Operand<First, Db, Scope> extends "table"
			? readonly [AstString<"">, ...Rest]
			: FormatError<Errors["FTS5_AUX_NEEDS_FTS5_TABLE"], [Name]>
		: Args
	: Args
