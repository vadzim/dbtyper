import type { JsqlDatabaseShape } from "./jsql-shapes.ts"
import type { DbtyperError, DbtyperErrorShape, FormatError, Errors } from "../dbtyper-error.ts"
import type { ExpressionParamsShape } from "../parser/parse-expression-ast.ts"
import type { ApplyStatements } from "../parser/parse-sql-statement.ts"
import type { DriverConfig } from "./sql-database.ts"
import type { SqlTypeShape } from "./sql-type-shape.ts"
import type { ApplySqlToTsConversion } from "./sql-to-ts-conversion.ts"
import type { ParserSyntax, ParserSyntaxOf } from "./dialect.ts"

type ExpectedRowSetResult = FormatError<Errors["STREAM_REQUIRES_A_ROW_RETURNING_STATEMENT"], []>

/**
 * STMT-20, STMT-Q6: `stream` of a skipped statement is the same 3501 with a hint naming its keyword. The hint is built
 * from the registry text rather than a second registry entry, because a code has one entry (EREG-3).
 */
type SkippedStatementStreamError<Keyword extends string> = DbtyperError<
	Errors["STREAM_REQUIRES_A_ROW_RETURNING_STATEMENT"]["code"],
	`${Errors["STREAM_REQUIRES_A_ROW_RETURNING_STATEMENT"]["msg"][0]}; dbtyper does not type ${Keyword}, use streamUntyped`
>

/** True when `R` is the "this statement has no rows" result (3501): the one place that reads the code as a marker. */
export type IsNoRowsResult<R> =
	R extends DbtyperError<Errors["STREAM_REQUIRES_A_ROW_RETURNING_STATEMENT"]["code"], string> ? true : false

/**
 * Returns SQL column types as strings (e.g., { id: "uuid", name: "text" }).
 * This is the internal representation before conversion to TypeScript types.
 *
 * For the public API with TypeScript types, import SqlSelectRow from sql-database.ts or index.ts.
 */
type SqlSelectResult<
	Db extends JsqlDatabaseShape,
	Text extends string,
	Params extends ExpressionParamsShape | null,
	Syntax extends ParserSyntax,
> =
	ApplyStatements<Db, Text, Params, Syntax> extends [unknown, infer Error, infer Result, ...unknown[]]
		? Error extends DbtyperErrorShape
			? Error
			: Result extends { returning: Record<string, SqlTypeShape> }
				? Result["returning"]
				: Result extends { skipped: infer Keyword extends string }
					? SkippedStatementStreamError<Keyword>
					: ExpectedRowSetResult
		: ExpectedRowSetResult

/**
 * Infers the **row object** type for SELECT/RETURNING statements.
 * Used by .stream() which requires statements that return rows.
 */
export type SqlSelectResultTs<
	Config extends DriverConfig,
	Db extends JsqlDatabaseShape,
	Text extends string,
	Params extends ExpressionParamsShape | null,
> = ApplySqlToTsConversion<Config, SqlSelectResult<Db, Text, Params, ParserSyntaxOf<Config>>, Db>
