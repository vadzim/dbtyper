import type { JsqlDataShape } from "../core/jsql-shapes.ts"
import type { JsqlDbGetTable } from "../core/jsql-utils.ts"
import type { ParserMonad } from "../lexer/parser-monad.ts"
import type { DbtyperErrorShape, Errors } from "../dbtyper-error.ts"
import type { ValueMismatchError } from "../core/dialect-types.ts"
import type { JsqlDatabaseShape } from "../core/jsql-shapes.ts"
import type { ExprEnvOf } from "./parse-expression-ast.ts"
import type { EmptyExpressionParams, ParseExpressionAST } from "./parse-expression.ts"
import type { ResolveExpressionAST } from "./resolve-expression.ts"

/**
 * PGT-63: the expression of `c tsvector GENERATED ALWAYS AS (<expr>) STORED`, typed over the table's columns like a
 * SELECT expression (an unknown column is 2300) and checked to be `tsvector` (2507, as CORE-16 for DEFAULT).
 * `Tokens` is at the `(`; `[rest, null | error]`, `rest` after the `)`. An unknown function is not checked (function
 * catalogs are the dialects', as for DEFAULT). `Db` holds the whole table: ADD COLUMN reads the table already in the
 * chain, CREATE TABLE types the expressions at its `)` ({@link CheckPendingGenerated}), so a later column is visible.
 */
export type ParseGeneratedTsvector<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Schema extends string,
	Table extends string,
	Name extends string,
	Type extends string,
> =
	ParseExpressionAST<Tokens, ExprEnvOf<Db, EmptyExpressionParams, GeneratedScope<Db, Schema, Table>>> extends [
		infer R extends ParserMonad,
		infer Ast,
		infer _Env,
	]
		? Ast extends DbtyperErrorShape
			? [R, Ast]
			: [
					R,
					GeneratedFits<
						ResolveExpressionAST<Ast & {}, Db, GeneratedScope<Db, Schema, Table>, EmptyExpressionParams>,
						Db,
						Name,
						Type
					>,
				]
		: never

/** The first error of the pending generated expressions (`Db["pendingGenerated"]`) typed over the finished table, or `null`. */
export type CheckPendingGenerated<
	Pending,
	Db extends JsqlDatabaseShape,
	Schema extends string,
	Table extends string,
> = Pending extends readonly [readonly [infer Name extends string, infer Stream], ...infer Rest]
	? Stream extends [infer Tokens extends ParserMonad]
		? ParseGeneratedTsvector<Tokens, Db, Schema, Table, Name, "tsvector"> extends [
				infer _R extends ParserMonad,
				infer E,
			]
			? E extends DbtyperErrorShape
				? E
				: CheckPendingGenerated<Rest, Db, Schema, Table>
			: never
		: never
	: null

type GeneratedScope<Db extends JsqlDatabaseShape, Schema extends string, Table extends string> = Record<
	Table,
	{
		schema: Schema
		table: Table
		columns: JsqlDbGetTable<Db, Schema, Table> extends infer Tbl extends JsqlDataShape ? Tbl["columns"] : {}
	}
>

type GeneratedFits<V, Db extends JsqlDatabaseShape, Name extends string, Type extends string> = V extends {
	__sql_parser_error_code__: Errors["UNKNOWN_FUNCTION"]["code"]
}
	? null
	: V extends DbtyperErrorShape
		? V
		: V extends { type: infer T extends string }
			? T extends "tsvector"
				? null
				: ValueMismatchError<Db, Name, Type>
			: never
