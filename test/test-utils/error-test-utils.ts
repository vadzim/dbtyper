import type { CreateParserMonad } from "../../src/lexer/parser-monad.ts"
import type { ParseSqlStatement } from "../../src/parser/parse-sql-statement-dispatch.ts"
import type { DbtyperError, DbtyperErrorShape, ErrorCodes, WithoutPlace } from "../../src/dbtyper-error.ts"
import type { DbPublicUsers } from "./test-databases.ts"
import type { JsqlDatabaseShape } from "../../src/core/jsql-shapes.ts"
import type { EmptyExpressionParams, ExpressionParamsShape } from "../../src/parser/parse-expression-ast.ts"
import type { DriverConfig } from "../../src/core/sql-database.ts"
import type { SqlSelectResultTs } from "../../src/core/sql-select-result-helper.ts"
import type { PostgresDriverConfig } from "../../src/postgres/postgres-sql-driver.ts"
import type { NeverInput } from "./type-test-utils.ts"

/**
 * The statement parsed from `S`, followed by {@link Rest}; the error as code and message, without the place it carries
 * (EREG-5: the place is tested in the error text, test/dialects/err-*-place-checks).
 */
export type ParseErrorneousText<S extends string> =
	ParseSqlStatement<CreateParserMonad<`${S};${Rest}`>, DbPublicUsers> extends [infer R, infer Db, infer E]
		? [R, Db, WithoutPlace<E>]
		: never

type Rest = "select 42;"
type TokensRest = CreateParserMonad<Rest>

export type ErrorneousResult<Code extends ErrorCodes, Message extends string> = [
	TokensRest,
	DbPublicUsers,
	DbtyperError<Code, Message>,
]

/**	@deprecated */
export type ExtractStreamError<
	Db extends JsqlDatabaseShape | DbtyperErrorShape,
	Query extends string,
	Params extends ExpressionParamsShape = EmptyExpressionParams,
	Config extends DriverConfig = PostgresDriverConfig,
> = Db extends JsqlDatabaseShape
	? SqlSelectResultTs<Config, Db, Query, Params> extends infer Error extends DbtyperErrorShape
		? Error
		: null
	: Db

/**
 * The code of a `Get*Error` result, or the result itself when it is not an error (`null`). Never-safe (#438): `never`
 * input, such as `GetQueryError` on the migrations instead of `.database()`, gives {@link NeverInput}, not a code.
 */
export type ErrorCode<E> = [E] extends [never]
	? NeverInput<"ErrorCode">
	: E extends { __sql_parser_error_code__: infer C }
		? C
		: E

/** The message of a `Get*Error` result, or the result itself when it is not an error; never-safe as {@link ErrorCode}. */
export type ErrorMessage<E> = [E] extends [never]
	? NeverInput<"ErrorMessage">
	: E extends { __sql_parser_error__: infer M }
		? M
		: E
