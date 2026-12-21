import type { JsqlDataShape } from "../core/jsql-shapes.ts"
import type { JsqlDbGetTable } from "../core/jsql-utils.ts"
import type { ParserMonad } from "../lexer/parser-monad.ts"
import type { DbtyperErrorShape, Errors } from "../dbtyper-error.ts"
import type { ValueMismatchError } from "../core/dialect-types.ts"
import type { ColumnCtx } from "./parse-column-constraints.ts"
import type { ExprEnvOf } from "./parse-expression-ast.ts"
import type { EmptyExpressionParams, ParseExpressionAST } from "./parse-expression.ts"
import type { ResolveExpressionAST } from "./resolve-expression.ts"

/**
 * PGT-63: the expression of `c tsvector GENERATED ALWAYS AS (<expr>) STORED`, typed over the table's columns like a
 * SELECT expression (an unknown column is 2300) and checked to be `tsvector` (2507, as CORE-16 for DEFAULT).
 * `Tokens` is at the `(`; `[rest, null | error]`, `rest` after the `)`. An unknown function is not checked (function
 * catalogs are the dialects', as for DEFAULT). Columns of a CREATE TABLE are those declared before this one
 * (`C["stack"]`); ADD COLUMN reads the table already in the chain.
 */
export type ParseGeneratedTsvector<Tokens extends ParserMonad, C extends ColumnCtx> =
	ParseExpressionAST<Tokens, ExprEnvOf<C["db"], EmptyExpressionParams, GeneratedScope<C>>> extends [
		infer R extends ParserMonad,
		infer Ast,
		infer _Env,
	]
		? Ast extends DbtyperErrorShape
			? [R, Ast]
			: [R, GeneratedFits<ResolveExpressionAST<Ast & {}, C["db"], GeneratedScope<C>, EmptyExpressionParams>, C>]
		: never

type GeneratedScope<C extends ColumnCtx> = Record<C["table"], GeneratedEntry<C>>

type GeneratedEntry<C extends ColumnCtx> = {
	schema: C["schema"]
	table: C["table"]
	columns: C["alter"] extends true
		? JsqlDbGetTable<C["db"], C["schema"], C["table"]> extends infer Tbl extends JsqlDataShape
			? Tbl["columns"]
			: {}
		: { [E in C["stack"][number] as E[0]]: E[1] }
}

type GeneratedFits<V, C extends ColumnCtx> = V extends { __sql_parser_error_code__: Errors["UNKNOWN_FUNCTION"]["code"] }
	? null
	: V extends DbtyperErrorShape
		? V
		: V extends { type: infer T extends string }
			? T extends "tsvector"
				? null
				: ValueMismatchError<C["db"], C["name"], C["type"]["type"]>
			: never
