// One statement of the text, by its first word: DDL, DML, SELECT, WITH and the statements dbtyper skips (STMT-20).
import type { PeekToken, SkipToken, ParserMonad } from "../lexer/parser-monad.ts"
import type { TokenEot, TokenIdent, TokenKey } from "../lexer/sql-lexer.ts"
import type { DbtyperErrorShape, FormatError, Errors } from "../dbtyper-error.ts"
import type { JsqlDatabaseShape } from "../core/jsql-shapes.ts"
import type { ParseDelete } from "./parse-delete.ts"
import type { ParseInsert } from "./parse-insert.ts"
import type { ParseSelectStatement } from "./parse-select.ts"
import type { ParseParenQuery } from "./parse-select-set-op.ts"
import type { ParseUpdate } from "./parse-update.ts"
import type { ParseWithStatement } from "./parse-select-cte.ts"
import type { SkipFailedStatement } from "./skip-statement.ts"
import type { EmptyExpressionParams, ExpressionParamsShape } from "./parse-expression-ast.ts"
import type {
	AsDdlResult,
	ParseOtherStatement,
	ParseAlter,
	ParseCreate,
	ParseDrop,
} from "./parse-sql-statement-other.ts"

export type ParseSqlStatement<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Params extends ExpressionParamsShape = EmptyExpressionParams,
> =
	PeekToken<Tokens> extends TokenEot
		? [Tokens, Db, null]
		: PeekToken<Tokens> extends TokenKey<"alter">
			? ParseAlter<SkipToken<Tokens>, Db> extends [
					infer R extends ParserMonad,
					infer D extends JsqlDatabaseShape,
					infer Res,
				]
				? AsDdlResult<R, D, Res>
				: never
			: PeekToken<Tokens> extends TokenKey<"create">
				? ParseCreate<SkipToken<Tokens>, Db, Params> extends [
						infer R extends ParserMonad,
						infer D extends JsqlDatabaseShape,
						infer Res,
					]
					? AsDdlResult<R, D, Res>
					: never
				: PeekToken<Tokens> extends TokenKey<"drop">
					? ParseDrop<SkipToken<Tokens>, Db> extends [
							infer R extends ParserMonad,
							infer D extends JsqlDatabaseShape,
							infer Res,
						]
						? AsDdlResult<R, D, Res>
						: never
					: PeekToken<Tokens> extends TokenKey<"delete">
						? ParseDelete<SkipToken<Tokens>, Db, Params>
						: PeekToken<Tokens> extends TokenKey<"insert">
							? ParseInsert<SkipToken<Tokens>, Db, Params>
							: PeekToken<Tokens> extends TokenIdent<"with">
								? ParseWithStatement<Tokens, Db, Params> // SEL-20, DML-21
								: PeekToken<Tokens> extends TokenKey<"select">
									? ParseSelectStatement<SkipToken<Tokens>, Db, Params>
									: PeekToken<Tokens> extends TokenKey<"update">
										? ParseUpdate<SkipToken<Tokens>, Db, Params>
										: PeekToken<Tokens> extends TokenKey<"replace">
											? // SQLT-39: `REPLACE INTO` is `INSERT OR REPLACE INTO`
												ParseInsert<SkipToken<Tokens>, Db, Params>
											: PeekToken<Tokens> extends TokenKey<"(">
												? ParseParenthesizedQuery<SkipToken<Tokens>, Db, Params>
												: ParseOtherStatement<Tokens, Db> extends [
															infer R extends ParserMonad,
															infer D extends JsqlDatabaseShape,
															infer Res,
													  ]
													? // STMT-20: a skipped statement keeps its first word for the 3501 message of `stream`
														AsDdlResult<R, D, Res, StatementKeyword<PeekToken<Tokens>>>
													: never

/** #157: `(SELECT …) [UNION (SELECT …) …];` is typed like the query without the parentheses (`Tokens` after `(`). */
type ParseParenthesizedQuery<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Params extends ExpressionParamsShape,
> =
	ParseParenQuery<Tokens, Db, Params> extends [infer R2 extends ParserMonad, infer _Db, infer Res2]
		? Res2 extends DbtyperErrorShape
			? [R2, Db, Res2]
			: PeekToken<R2> extends TokenKey<";"> | TokenEot
				? [SkipToken<R2>, Db, Res2]
				: SkipFailedStatement<R2, Db, FormatError<Errors["EXPECTED_SEMICOLON"], ["SELECT"]>>
		: never

/** STMT-20: the first word of a statement, as the 3501 message of `stream` names it (`PRAGMA`, `EXPLAIN`). */
type StatementKeyword<Tok> = Tok extends { value: infer Word extends string } ? Uppercase<Word> : never
