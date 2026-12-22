import type { UnexpectedWordError } from "./unexpected-word.ts"
import type { DbDialectOnlyError } from "../core/dialect.ts"
import type { JsqlDatabaseShape, JsqlDataShape, JsqlSelectStatementResult } from "../core/jsql-shapes.ts"
import type { PeekToken, SkipToken } from "../lexer/parser-monad.ts"
import type { TokenEot } from "../lexer/sql-lexer.ts"
import type { TokenKey } from "../lexer/sql-lexer.ts"
import type { ParserMonad } from "../lexer/parser-monad.ts"
import type { FormatError, Errors, DbtyperError, DbtyperErrorShape } from "../dbtyper-error.ts"
import type { SkipFailedStatement } from "./skip-statement.ts"
import type { ParseAlias } from "./parse-alias.ts"
import type { IndexNamesOf } from "./parse-index.ts"
import type { ParseTableRef, TableRefTarget } from "./parse-table-ref.ts"
import type { ParserRefErrorThirdSentinel } from "./parser-ref-error-third-sentinel.ts"
import type { CteDefsOnly, MergeFromItems, MergeScope, ScopeMap, TableScopeColumns } from "./parser-scope.ts"
import type { ParseFromJoinScope } from "./parse-select-from.ts"
import type { EmptyExpressionParams, ExpressionParamsShape } from "./parse-expression.ts"

import type { ParseWhereExpression } from "./parse-where-expression.ts"
import type { ParseAndResolveReturningClause } from "./parse-select-returning.ts"
import type { NarrowScopeBy, TargetsOf } from "./narrow-not-null.ts"

/** `Ctes`: the CTE definitions of a `WITH … DELETE` (DML-21), visible by name in the subqueries of WHERE and RETURNING. */
export type ParseDelete<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Params extends ExpressionParamsShape = EmptyExpressionParams,
	Ctes extends ScopeMap = {},
> =
	PeekToken<Tokens> extends TokenKey<"from">
		? ParseDeleteAfterFrom<SkipToken<Tokens>, Db, Params, Ctes>
		: SkipFailedStatement<Tokens, Db, FormatError<Errors["EXPECTED_FROM_AFTER_DELETE"], []>>

type ParseDeleteAfterFrom<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Params extends ExpressionParamsShape,
	Ctes extends ScopeMap,
> =
	ParseDeleteFromTableRef<Tokens, Db, Ctes, Params> extends [infer R extends ParserMonad, infer Mid, infer Third]
		? Mid extends DbtyperErrorShape
			? Third extends ParserRefErrorThirdSentinel
				? [R, Db, Mid]
				: never
			: Mid extends null
				? Third extends ScopeMap
					? PeekToken<R> extends TokenKey<"using">
						? DbDialectOnlyError<Db, "pg-delete-using"> extends infer OnlyErr extends DbtyperErrorShape
							? [R, Db, OnlyErr]
							: ParseDeleteUsingClause<SkipToken<R>, Db, Third, Params>
						: PeekToken<R> extends TokenKey<"where">
							? SkipToken<R> extends infer Rw0 extends ParserMonad
								? ParseWhereExpression<Rw0, Db, Third, Params, "WHERE", true, "none"> extends [
										infer Rw extends ParserMonad,
										infer We,
									]
									? We extends DbtyperErrorShape
										? [Rw, Db, We]
										: FinishDeleteStatement<Rw, Db, NarrowScopeBy<Third, TargetsOf<We>>, Params> // CORE-29
									: never
								: never
							: FinishDeleteStatement<R, Db, Third, Params>
					: never
				: never
		: never

type ParseDeleteUsingClause<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape,
> =
	ParseDeleteUsingTableRef<Tokens, Db, Scope, Params> extends [
		infer RUsing extends ParserMonad,
		infer UsingErr,
		infer UsingScope,
	]
		? UsingErr extends DbtyperErrorShape
			? [RUsing, Db, UsingErr]
			: UsingScope extends ScopeMap
				? MergeFromItems<Scope, UsingScope> extends infer MergedScope
					? MergedScope extends ScopeMap
						? PeekToken<RUsing> extends TokenKey<"where">
							? SkipToken<RUsing> extends infer Rw0 extends ParserMonad
								? ParseWhereExpression<Rw0, Db, MergedScope, Params, "WHERE", true, "none"> extends [
										infer Rw extends ParserMonad,
										infer We,
									]
									? We extends DbtyperErrorShape
										? [Rw, Db, We]
										: FinishDeleteStatement<
												Rw,
												Db,
												NarrowScopeBy<MergedScope, TargetsOf<We>>,
												Params
											> // CORE-29
									: never
								: never
							: FinishDeleteStatement<RUsing, Db, MergedScope, Params>
						: never
					: never
				: never
		: never

/**
 * DML-22 (PostgreSQL): `USING` takes a whole FROM list, as SELECT does: comma items (SEL-43), joins, derived tables
 * and the CTEs of a `WITH … DELETE`. An unknown table is named as one of DELETE USING.
 */
type ParseDeleteUsingTableRef<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape,
> =
	ParseFromJoinScope<Tokens, Db, CteDefsOnly<Scope>, Params> extends [infer R extends ParserMonad, infer E, infer S]
		? E extends DbtyperErrorShape
			? [R, InDeleteUsing<E>, S]
			: [R, E, S]
		: never

type InDeleteUsing<E> =
	E extends DbtyperError<
		infer C extends Errors["UNKNOWN_TABLE" | "UNKNOWN_SCHEMA_OR_TABLE"]["code"],
		`${infer M} in FROM`
	>
		? DbtyperError<C, `${M} in DELETE USING`>
		: E

type FinishDeleteStatement<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Scope extends ScopeMap = {},
	Params extends ExpressionParamsShape = EmptyExpressionParams,
> =
	PeekToken<Tokens> extends TokenKey<"returning">
		? SkipToken<Tokens> extends infer Rr extends ParserMonad
			? ParseAndResolveReturningClause<Rr, Db, Scope, Params> extends [
					infer Ra extends ParserMonad,
					infer DbA extends JsqlDatabaseShape,
					infer Ret,
				]
				? Ret extends DbtyperErrorShape
					? [Ra, DbA, Ret]
					: Ret extends JsqlSelectStatementResult
						? FinishDeleteSemicolon<Ra, DbA, Ret>
						: never
				: never
			: never
		: FinishDeleteSemicolon<Tokens, Db, null>

type FinishDeleteSemicolon<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Returning extends JsqlSelectStatementResult | null,
> =
	PeekToken<Tokens> extends TokenKey<";"> | TokenEot
		? [SkipToken<Tokens>, Db, Returning]
		: [Db, PeekToken<Tokens>] extends [{ cteDml: true }, TokenKey<")">]
			? [Tokens, Db, Returning] // PGT-26: the DELETE of a data-modifying CTE ends at `)`
			: SkipFailedStatement<
					Tokens,
					Db,
					// ERR-23: a misspelled clause keyword at the stop
					UnexpectedWordError<
						null,
						PeekToken<Tokens>,
						PeekToken<Tokens, "place">,
						FormatError<Errors["EXPECTED_SEMICOLON"], ["DELETE"]>
					>
				>

type ParseDeleteFromTableRef<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape,
> =
	ParseTableRef<Tokens, Db, "DELETE FROM", "DELETE"> extends [infer R extends ParserMonad, infer E, infer Target]
		? E extends null
			? Target extends TableRefTarget<
					infer Sch extends string,
					infer Tab extends string,
					infer Tbl extends JsqlDataShape
				>
				? ParseDeleteAliasAfterTable<R, Db, Sch, Tab, Tbl, Scope, Params>
				: never
			: [R, E, Target]
		: never

type DeleteAliasRow = {
	ends: TokenKey<"using" | "where" | "returning" | ";"> | TokenEot
	bare: "dml"
	verb: "DELETE"
	afterAs: FormatError<Errors["EXPECTED_ALIAS_OR_END_OF_TABLE_IN_DELETE_FROM"], []>
	bad: FormatError<Errors["EXPECTED_ALIAS_OR_END_OF_TABLE_IN_DELETE_FROM"], []>
	tail: never
	tailError: null
}

/** `DELETE FROM t [[AS] alias] [INDEXED BY i | NOT INDEXED]`: on SQLite the alias needs AS (`bareDmlAlias`). */
type ParseDeleteAliasAfterTable<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Sch extends string,
	Tab extends string,
	Tbl extends JsqlDataShape,
	Scope extends ScopeMap,
	_Params extends ExpressionParamsShape,
> = [Db, PeekToken<Tokens>] extends [{ cteDml: true }, TokenKey<")">]
	? [Tokens, null, MergeScope<Record<Tab, { schema: Sch; table: Tab; columns: TableScopeColumns<Tbl> }>, Scope>] // PGT-26: `(DELETE FROM t)`
	: ParseAlias<Tokens, Db, DeleteAliasRow, { table: Tab; indexes: IndexNamesOf<Tbl> }> extends [
				infer R extends ParserMonad,
				infer E,
				infer Alias,
		  ]
		? E extends null
			? [
					R,
					null,
					MergeScope<
						Record<
							Alias extends string ? Alias : Tab,
							{ schema: Sch; table: Tab; columns: TableScopeColumns<Tbl> }
						>,
						Scope
					>,
				]
			: [R, E, Alias]
		: never
