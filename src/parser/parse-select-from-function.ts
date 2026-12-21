import type { AstCall, AstFromCall, ExprEnvOf } from "./parse-expression-ast.ts"
import type { DialectFact } from "../core/dialect.ts"
import type { DeclaredSetofName, FunctionCatalogOf } from "./declared-functions.ts"
import type { JsqlDatabaseShape } from "../core/jsql-shapes.ts"
import type { PeekToken, SkipToken, ParserMonad } from "../lexer/parser-monad.ts"
import type { TokenKey } from "../lexer/sql-lexer.ts"
import type { ParseParenNameList } from "./parse-select-cte.ts"
import type { FormatError, Errors, DbtyperErrorShape } from "../dbtyper-error.ts"
import type { ExpressionParamsShape, ScalarExprAst } from "./parse-expression.ts"
import type { ParseCallArgs } from "./parse-function-call.ts"
import type { ResolveExpressionAST } from "./resolve-expression.ts"
import type { ParseAlias } from "./parse-alias.ts"
import type { ParserRefErrorThirdSentinel } from "./parser-ref-error-third-sentinel.ts"
import type { MergeScope, ScopeMap } from "./parser-scope.ts"
import type { WithErrorClause } from "./resolve-column-ref.ts"
import type { SqlTypeShape, NonNull } from "../core/sql-type-shape.ts"
import type { FromItemEndToken } from "./parse-select-from.ts"

/** PGT-32, PGT-45: the one-column set-returning functions that may be a FROM item (`fromFunctions` of the catalog). */
export type FromFunctionName<Db> = (keyof DialectFact<Db, "functionCatalog">["fromFunctions"] | DeclaredSetofName<Db>) &
	string

/** SQLT-69: the table-valued functions of the chain's dialect (`tables` of its function catalog). */
export type TableFunctionName<Db> = keyof FunctionCatalogOf<Db>["tables"] & string

/**
 * #286: the name a FROM function gives its column itself (`value`), or `null` (named after the alias or function);
 * PGT-53: a table-valued function's column order.
 */
type OwnColumnName<Db, Name extends string> = Name extends keyof DialectFact<Db, "functionCatalog">["fromFunctions"]
	? DialectFact<Db, "functionCatalog">["fromFunctions"][Name]
	: null

/**
 * The element type of a FROM function: non-null (a NULL or empty argument gives no row), unless the catalog row says
 * the element itself may be NULL (`jsonb_array_elements_text`: a JSON `null` element, PGT-45).
 */
type FromFunctionColumn<Db, Name extends string, V extends SqlTypeShape> = DialectFact<
	Db,
	"functionCatalog"
>["rows"] extends infer Rows
	? Name extends keyof Rows
		? Rows[Name] extends readonly [unknown, "null", ...unknown[]]
			? V
			: NonNull<V>
		: NonNull<V>
	: never

/**
 * PGT-32: `FROM unnest(array) [AS] alias[(col)]`, `FROM generate_series(a, b[, step]) [AS] alias[(col)]`: a one-column
 * relation of the element type; PGT-45 (#286): the JSON set-returning functions too. The call is parsed and resolved
 * by the expression parser (in the scope of the items before it, so a `JOIN unnest(t.tags)` sees `t`); the column is
 * named by the column alias, else the alias, else the function's own column name, else the function name.
 * SQLT-69…SQLT-71: a table-valued function (`json_each`, `json_tree`) is parsed the same way, as a call marked `from`
 * (the catalog checks its arguments and types its parameters); its columns are the catalog's `tables` row.
 */
export type ParseFromFunction<
	AtParen extends ParserMonad,
	Name extends string,
	Db extends JsqlDatabaseShape,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape,
> =
	ParseCallArgs<SkipToken<AtParen>, readonly [Name], ExprEnvOf<Db, Params, Scope>> extends [
		infer R extends ParserMonad,
		infer Args,
		infer _Env,
		...infer _Tail,
	]
		? Args extends DbtyperErrorShape
			? [R, Args, ParserRefErrorThirdSentinel]
			: Args extends readonly (ScalarExprAst | { kind: "star" })[]
				? ResolveExpressionAST<
						Lowercase<Name> extends TableFunctionName<Db> ? AstFromCall<Name, Args> : AstCall<Name, Args>,
						Db,
						Scope,
						Params
					> extends infer V
					? V extends DbtyperErrorShape
						? [R, WithErrorClause<V, "FROM">, ParserRefErrorThirdSentinel]
						: Lowercase<Name> extends TableFunctionName<Db>
							? ParseTableFunctionAlias<R, Db, Name, Lowercase<Name>, Scope>
							: V extends SqlTypeShape
								? ParseFromFunctionAlias<
										R,
										Db,
										Name,
										FromFunctionColumn<Db, Name, V>,
										OwnColumnName<Db, Name>,
										Scope
									>
								: never
					: never
				: never
		: never

type FunctionAliasRow = {
	ends: FromItemEndToken
	bare: "allowed"
	verb: ""
	afterAs: FormatError<Errors["EXPECTED_ALIAS_NAME_AFTER_AS"], []>
	bad: FormatError<Errors["EXPECTED_ALIAS_NAME_AFTER_AS"], []>
	tail: never
	tailError: null
}

/** `[AS] alias [(column)]` after a FROM function; no alias keeps the function name. */
type ParseFromFunctionAlias<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Name extends string,
	Col extends SqlTypeShape,
	Own,
	Scope extends ScopeMap,
> =
	ParseAlias<Tokens, Db, FunctionAliasRow> extends [infer R extends ParserMonad, infer E, infer Alias]
		? E extends null
			? Alias extends string
				? ParseFromFunctionAliasColumn<R, Name, Alias, Col, Own, Scope>
				: [R, null, MergeScope<Record<Name, FromFunctionEntry<Own extends string ? Own : Name, Col>>, Scope>]
			: [R, E, Alias]
		: never

/**
 * `[AS] alias [(a, …)]` after a table-valued function (SQLT-69); no alias keeps the function name. PGT-53: a function
 * whose `fromFunctions` row lists its column order takes a column alias list, which renames its columns in order.
 */
type ParseTableFunctionAlias<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Name extends string,
	L extends TableFunctionName<Db>,
	Scope extends ScopeMap,
> =
	ParseAlias<Tokens, Db, FunctionAliasRow> extends [infer R extends ParserMonad, infer E, infer Alias]
		? E extends null
			? FunctionCatalogOf<Db>["tables"][L] extends infer Cols extends Record<string, SqlTypeShape>
				? Alias extends string
					? OwnColumnName<Db, L> extends infer Order extends readonly string[]
						? ParseColumnAliases<R, Name, Order["length"]> extends [
								infer Rc extends ParserMonad,
								infer Names,
							]
							? Names extends readonly string[]
								? [
										Rc,
										null,
										MergeScope<
											Record<Alias, TableFunctionEntry<RenamedColumns<Cols, Order, Names>>>,
											Scope
										>,
									]
								: [Rc, Names, ParserRefErrorThirdSentinel]
							: never
						: [R, null, MergeScope<Record<Alias, TableFunctionEntry<Cols>>, Scope>]
					: [R, null, MergeScope<Record<Name, TableFunctionEntry<Cols>>, Scope>]
				: never
			: [R, E, Alias]
		: never

type TableFunctionEntry<Cols> = { schema: "__subquery__"; table: "__subquery__"; columns: Cols }

/**
 * PGT-53: the optional `(a, …)` after a FROM function's alias as `[rest, names | error]` (`[]` when absent); more
 * names than the function's `Count` columns is 3648, as in PostgreSQL.
 */
type ParseColumnAliases<Rn extends ParserMonad, Name extends string, Count extends number> =
	PeekToken<Rn> extends TokenKey<"(">
		? ParseParenNameList<SkipToken<Rn>, [], "alias"> extends [infer R extends ParserMonad, infer Names]
			? Names extends readonly string[]
				? `${Names["length"]}` extends `${CountsBelowOrAt<Count>}`
					? [R, Names]
					: [R, FormatError<Errors["TOO_MANY_COLUMN_ALIASES_FOR_FUNCTION"], [Name, `${Count}`]>]
				: [R, Names]
			: never
		: [Rn, []]

/** `"0" | … | "N"` as numbers (N is a function's small column count). */
type CountsBelowOrAt<N extends number, Acc extends readonly unknown[] = []> = Acc["length"] extends N
	? N
	: Acc["length"] | CountsBelowOrAt<N, [...Acc, unknown]>

/** The columns `Cols` with the first names of `Order` renamed to `Names` in order (PGT-53). */
type RenamedColumns<Cols, Order, Names extends readonly string[]> = Names extends readonly []
	? Cols
	: { [K in keyof Cols as K extends string ? RenamedTo<K, Order, Names> : K]: Cols[K] }

type RenamedTo<K extends string, Order, Names> = Order extends readonly [infer O, ...infer OR]
	? Names extends readonly [infer N, ...infer NR]
		? K extends O
			? N
			: RenamedTo<K, OR, NR>
		: K
	: K

/**
 * The optional `(column)` after the alias of a FROM function (more than one is 3648, PGT-53). Without it, a function
 * with its own column name (#286: `value`) keeps that name for `alias.value`, and the alias reads the element too
 * (PostgreSQL's whole-row reference of a one-column function: `FROM jsonb_array_elements(x) AS e` then `e ->> 'k'`);
 * the own name is hidden from unqualified lookup and `*`, so `*` gives the alias (PostgreSQL: `value`, a known
 * difference).
 */
type ParseFromFunctionAliasColumn<
	Rn extends ParserMonad,
	Name extends string,
	Alias extends string,
	Col extends SqlTypeShape,
	Own,
	Scope extends ScopeMap,
> =
	ParseColumnAliases<Rn, Name, 1> extends [infer R extends ParserMonad, infer Names]
		? Names extends readonly [infer ColName extends string]
			? [R, null, MergeScope<Record<Alias, FromFunctionEntry<ColName, Col>>, Scope>]
			: Names extends DbtyperErrorShape
				? [R, Names, ParserRefErrorThirdSentinel]
				: Own extends string
					? Own extends Alias
						? [R, null, MergeScope<Record<Alias, FromFunctionEntry<Alias, Col>>, Scope>]
						: [
								R,
								null,
								MergeScope<
									Record<
										Alias,
										{
											schema: "__subquery__"
											table: "__subquery__"
											columns: Record<Alias | Own, Col>
											hidden: Own
										}
									>,
									Scope
								>,
							]
					: [R, null, MergeScope<Record<Alias, FromFunctionEntry<Alias, Col>>, Scope>]
		: never

type FromFunctionEntry<ColName extends string, Col extends SqlTypeShape> = {
	schema: "__subquery__"
	table: "__subquery__"
	columns: Record<ColName, Col>
}
