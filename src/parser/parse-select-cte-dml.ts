import type { JsqlDatabaseShape } from "../core/jsql-shapes.ts"
import type { SkipToken, ParserMonad, PeekToken } from "../lexer/parser-monad.ts"
import type { TokenKey } from "../lexer/sql-lexer.ts"
import type { DbtyperErrorShape } from "../dbtyper-error.ts"
import type { ExpressionParamsShape } from "./parse-expression.ts"
import type { SqlTypeShape } from "../core/sql-type-shape.ts"
import type { SkipFailedExpression } from "./skip-statement.ts"
import type { ParseInsert } from "./parse-insert.ts"
import type { ParseUpdate } from "./parse-update.ts"
import type { ParseDelete } from "./parse-delete.ts"
import type { ApplyCteColumnList } from "./parse-select-cte.ts"
import type { ConsumeClosingParen } from "./parse-select-subquery.ts"

/**
 * PGT-26: `WITH x AS (INSERT | UPDATE | DELETE … [RETURNING …])`: the statement is parsed by its own parser (it ends
 * at `)` instead of `;`); the CTE has the RETURNING columns, or none. Returns `[Tokens, Result | error]` after `)`.
 */
export type ParseCteDml<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Params extends ExpressionParamsShape,
	Cols,
	CteName extends string,
> =
	PeekToken<Tokens> extends TokenKey<"insert">
		? ParseInsert<SkipToken<Tokens>, Db & { cteDml: true }, Params> extends [
				infer R1 extends ParserMonad,
				infer _Db2,
				infer Res,
			]
			? FinishCteDml<R1, Res, Cols, CteName>
			: never
		: PeekToken<Tokens> extends TokenKey<"update">
			? ParseUpdate<SkipToken<Tokens>, Db & { cteDml: true }, Params> extends [
					infer R1 extends ParserMonad,
					infer _Db2,
					infer Res,
				]
				? FinishCteDml<R1, Res, Cols, CteName>
				: never
			: ParseDelete<SkipToken<Tokens>, Db & { cteDml: true }, Params> extends [
						infer R1 extends ParserMonad,
						infer _Db2,
						infer Res,
				  ]
				? FinishCteDml<R1, Res, Cols, CteName>
				: never

/** The RETURNING columns of the data-modifying CTE are its columns (none without RETURNING); then `)`. */
type FinishCteDml<R1 extends ParserMonad, Res, Cols, CteName extends string> = Res extends DbtyperErrorShape
	? SkipFailedExpression<R1, Res>
	: Res extends { returning: infer Ret }
		? ApplyCteColumnList<
				{ kind: "select"; returning: Ret extends Record<string, SqlTypeShape> ? Ret : {} },
				Cols,
				CteName
			> extends infer Named
			? Named extends DbtyperErrorShape
				? SkipFailedExpression<R1, Named>
				: ConsumeClosingParen<R1, Named>
			: never
		: never
