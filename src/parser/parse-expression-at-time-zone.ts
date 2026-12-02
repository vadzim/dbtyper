import type { AstCall, AstString, ExprParseEnv, ScalarExprAst } from "./parse-expression-ast.ts"
import type { DbtyperErrorShape } from "../dbtyper-error.ts"
import type { DbDialectOnlyError } from "../core/dialect.ts"
import type { ParserMonad, PeekToken, SkipToken } from "../lexer/parser-monad.ts"
import type { TokenIdent } from "../lexer/sql-lexer.ts"
import type { SkipFailedExpressionWithEnv } from "./skip-statement.ts"
import type { ParsePgCastSuffixTail } from "./parse-expression-cast.ts"
import type { TryOperandScalarUntyped } from "./parse-expression-paren.ts"

/**
 * #250: `<expr> AT TIME ZONE <zone>` and `<expr> AT LOCAL` after the operand (`R` is past `AT`). PostgreSQL runs them
 * as the function `timezone(zone, expr)` (https://www.postgresql.org/docs/current/functions-datetime.html#FUNCTIONS-DATETIME-ZONECONVERT),
 * so they become that call and the catalog row `timezone` types them. The zone is a high-precedence operand (a
 * literal, a parameter, a column, a call, with `::`). `false` when `AT` starts neither form (it is then an alias).
 * A SQLite chain has neither: 1900 (DSEL-5, data row `pg-at-time-zone`).
 */
export type ParseAtTimeZone<R extends ParserMonad, Acc extends ScalarExprAst, Env extends ExprParseEnv> =
	PeekToken<R> extends TokenIdent<"local">
		? OnlyInPostgres<
				SkipToken<R>,
				Env,
				[SkipToken<R>, AstCall<"timezone", readonly [AstString<"local">, Acc]>, Env]
			>
		: PeekToken<R> extends TokenIdent<"time">
			? SkipToken<R> extends infer R1 extends ParserMonad
				? PeekToken<R1> extends TokenIdent<"zone">
					? OnlyInPostgres<SkipToken<R1>, Env, ParseZoneOperand<SkipToken<R1>, Acc, Env>>
					: false
				: never
			: false

/** DSEL-5: the other-dialect error 1900 in a SQLite chain, else `Then`. */
type OnlyInPostgres<R extends ParserMonad, Env extends ExprParseEnv, Then> =
	DbDialectOnlyError<Env["db"], "pg-at-time-zone"> extends infer E extends DbtyperErrorShape
		? SkipFailedExpressionWithEnv<R, E, Env>
		: Then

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
