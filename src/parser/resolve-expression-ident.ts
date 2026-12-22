import type { JsqlDatabaseShape } from "../core/jsql-shapes.ts"
import type { SqlTypeOf, SqlTypeShape } from "../core/sql-type-shape.ts"
import type { DbtyperErrorShape, Errors, FormatError } from "../dbtyper-error.ts"
import type { ExpressionParamsShape } from "./parse-expression.ts"
import type { ScopeMap } from "./parser-scope.ts"
import type { ResolveColumnRefValue } from "./resolve-column-ref.ts"
import type { DialectFact } from "../core/dialect.ts"
import type { ErrorAtName } from "../lexer/parser-monad.ts"
import type { CatalogRow } from "./function-catalog.ts"
import type { AstCall } from "./parse-expression-ast.ts"
import type { ResolveExpressionAST } from "./resolve-expression.ts"
import type { NearColumnName } from "./name-suggest.ts"

/**
 * PARAM-14: reading a parameter the usage probe (src/core/param-probe.ts) has marked is an error that says "used";
 * `__param_read__` is the key of the parameter that was read.
 */
export type ReadParam<S> = S extends { type: "param-read-probe"; arg: infer Key }
	? FormatError<Errors["PARAMETER_PROBE_READ"], []> & { __param_read__: Key }
	: S

export type LookupParam<Params extends ExpressionParamsShape, Name extends string> = Name extends keyof Params
	? ReadParam<Params[Name]>
	: FormatError<Errors["UNKNOWN_QUERY_PARAMETER"], [Name]>

export type LookupPositionalParam<
	Params extends ExpressionParamsShape,
	Index extends number,
> = Params extends readonly SqlTypeShape[]
	? // PARAM-13: for a tuple (`["a"]`) an index beyond its length is out of bounds; a plain array has no known length
		number extends Params["length"]
		? Params[number]
		: `${Index}` extends keyof Params
			? ReadParam<Params[Index]>
			: FormatError<Errors["POSITIONAL_PARAMETER_OUT_OF_BOUNDS"], [Index]>
	: FormatError<Errors["POSITIONAL_PARAMETER_REQUIRES_ARRAY"], []>

/**
 * The value of a parameter node (`:name`, `$1`), or its error placed at the parameter where the node keeps its place
 * (#389, ERR-14: 2400, 2404; `at`, as in `AstCol`).
 */
export type ParamNodeValue<Ast, Params extends ExpressionParamsShape> = Ast extends {
	kind: "param"
	name: infer N extends string
	at: infer At
}
	? NameErrorAt<LookupParam<Params, N>, At, 1>
	: Ast extends { kind: "positional-param"; index: infer I extends number; at: infer At }
		? NameErrorAt<LookupPositionalParam<Params, I>, At, 1>
		: never

/**
 * A column reference's value or error; `At`: where the name is written (`AstCol`), the place of its error
 * (#384, ERR-Q10 A, ERR-14: the name as written, qualifier kept). Placed on the error branch only (ERR-21).
 */
export type ResolveIdentChainValue<
	Db extends JsqlDatabaseShape,
	Scope extends ScopeMap,
	Parts extends readonly [string] | readonly [string, string] | readonly [string, string, string],
	At = null,
> =
	ResolveColumnRefValue<Db, Scope, Parts> extends infer V
		? V extends DbtyperErrorShape
			? NameErrorAt<Suggested<BareCallOr<V, Db, Scope, Parts>, At, Db, Scope, Parts>, At, NameTokens<Parts>>
			: V extends { sql: infer Sql extends SqlTypeShape }
				? Sql extends { pseudo: true }
					? PseudoColumnValue<Sql>
					: Sql
				: never
		: never

/**
 * `V` placed at the name of `Tokens` tokens when it is an error and the name's place `At` is known (#384, ERR-Q10 A):
 * in a text parsed again with `place-names`; elsewhere a node keeps `null` (`PeekToken<_, "name">`).
 */
export type NameErrorAt<V, At, Tokens extends number> = V extends DbtyperErrorShape
	? At extends string
		? ErrorAtName<V, At, Tokens>
		: V
	: V

/**
 * ERR-24: an unknown bare column (2300) with the column of the scope one edit away ({@link NearColumnName}) as its
 * suggestion, which its error text turns into 2302 (`WithSuggestion`, src/dbtyper-error.ts). Only in the text parsed
 * again for the place of the error (`At` known, `place-names`), so a valid query and the first run of an invalid one
 * pay nothing for it (P-12).
 */
type Suggested<V, At, Db, Scope extends ScopeMap, Parts> = At extends string
	? Parts extends readonly [infer Col extends string]
		? V extends { __sql_parser_error_code__: Errors["UNKNOWN_COLUMN"]["code"] }
			? NearColumnName<Db, Scope, Col> extends infer N extends string
				? [N] extends [never]
					? V
					: V & { __sql_error_suggestion__: N }
				: V
			: V
		: V
	: V

/** #389: `schema.table.*` of no FROM item: 2200 naming `schema.table` as written, at it. */
export type UnknownQualifiedStar<Name extends string, At> = NameErrorAt<
	FormatError<Errors["UNKNOWN_TABLE"], [Name, "SELECT ... *"]>,
	At,
	5
>

/** The tokens of a name of `Parts` parts, the dots counted. */
export type NameTokens<Parts extends readonly unknown[]> = Parts extends readonly [unknown]
	? 1
	: Parts extends readonly [unknown, unknown]
		? 3
		: 5

/**
 * A pseudo-column (a rowid, SQLT-15; an FTS5 table's `rank` or table-name column, SQLT-58) read as a value: a plain
 * value of its type, so a subquery, CTE or view that selects it has it in its `*`, as in SQLite. The table-name column
 * is 1926 (SQLT-60): MATCH and the auxiliary functions read it unresolved (src/parser/resolve-fts5.ts).
 */
type PseudoColumnValue<Sql extends SqlTypeShape> = Sql extends { fts5Table: infer T extends string }
	? FormatError<Errors["FTS5_TABLE_COLUMN_MISUSE"], [T]>
	: SqlTypeOf<Sql["type"], Sql["arg"], Sql["nullable"]>

/**
 * #281: a name that is no column but a catalog function of arity `bare` (PostgreSQL's `current_schema`) is that call
 * without parentheses, as the engine reads it; anything else keeps the column error `V`.
 */
type BareCallOr<V, Db extends JsqlDatabaseShape, Scope extends ScopeMap, Parts> = V extends {
	__sql_parser_error_code__: 2300
}
	? Parts extends readonly [infer N extends string]
		? IsBareRow<CatalogRow<DialectFact<Db, "functionCatalog">, N, 0>> extends true
			? ResolveExpressionAST<AstCall<N, readonly []>, Db, Scope>
			: V
		: V
	: V

type IsBareRow<Row> = [Row] extends [never]
	? false
	: Row extends readonly [unknown, unknown, unknown, "bare" | "bareOpt", ...unknown[]]
		? true
		: false
