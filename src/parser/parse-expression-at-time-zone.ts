import type { AstCall, AstString, ExprParseEnv, ScalarExprAst } from "./parse-expression-ast.ts"
import type { DbtyperErrorShape } from "../dbtyper-error.ts"
import type { DbDialectOnlyError } from "../core/dialect.ts"
import type { ParserMonad, PeekToken, SkipToken } from "../lexer/parser-monad.ts"
import type { TokenKey } from "../lexer/sql-lexer.ts"
import type { SkipFailedExpressionWithEnv } from "./skip-statement.ts"
import type { ParsePgCastSuffixTail } from "./parse-expression-cast.ts"
import type { TryOperandScalarUntyped } from "./parse-expression-paren.ts"

/**
 * #250: `<expr> AT TIME ZONE <zone>` and `<expr> AT LOCAL` after the operand (`R` is at the key token the lexer makes
 * of either phrase). PostgreSQL runs them as the function `timezone(zone, expr)`
 * (https://www.postgresql.org/docs/current/functions-datetime.html#FUNCTIONS-DATETIME-ZONECONVERT), so they become
 * that call and the catalog row `timezone` types them. The zone is a high-precedence operand (a literal, a parameter,
 * a column, a call, with `::`). A SQLite chain has neither: 1900 (DSEL-5, data row `pg-at-time-zone`).
 */
export type ParseAtTimeZone<R extends ParserMonad, Acc extends ScalarExprAst, Env extends ExprParseEnv> =
	PeekToken<R> extends TokenKey<"at local">
		? OnlyInPostgres<SkipToken<R>, Env, AstCall<"timezone", readonly [AstString<"local">, Acc]>>
		: OnlyInPostgresZone<SkipToken<R>, Acc, Env>

/** DSEL-5: the other-dialect error 1900 in a SQLite chain, else `Ast`. */
type OnlyInPostgres<R extends ParserMonad, Env extends ExprParseEnv, Ast> =
	DbDialectOnlyError<Env["db"], "pg-at-time-zone"> extends infer E extends DbtyperErrorShape
		? SkipFailedExpressionWithEnv<R, E, Env>
		: [R, Ast, Env]

type OnlyInPostgresZone<R extends ParserMonad, Acc extends ScalarExprAst, Env extends ExprParseEnv> =
	DbDialectOnlyError<Env["db"], "pg-at-time-zone"> extends infer E extends DbtyperErrorShape
		? SkipFailedExpressionWithEnv<R, E, Env>
		: ParseZoneOperand<R, Acc, Env>

type ParseZoneOperand<R extends ParserMonad, Acc extends ScalarExprAst, Env extends ExprParseEnv> =
	TryOperandScalarUntyped<R, Env> extends [infer R2 extends ParserMonad, infer Zone, infer Env2 extends ExprParseEnv]
		? Zone extends DbtyperErrorShape
			? SkipFailedExpressionWithEnv<R2, Zone, Env2>
			: Zone extends ScalarExprAst
				? ParsePgCastSuffixTail<R2, Zone, Env2["db"]> extends [
						infer R3 extends ParserMonad,
						infer ZoneC extends ScalarExprAst,
					]
					? [R3, AstCall<"timezone", readonly [ZoneC, Acc]>, Env2]
					: never
				: never
		: never
