import type { PeekToken, ParserMonad } from "../lexer/parser-monad.ts"
import type { TokenIdent, TokenKey } from "../lexer/sql-lexer.ts"
import type { Errors, FormatError } from "../dbtyper-error.ts"
import type { JsqlDatabaseShape } from "../core/jsql-shapes.ts"
import type { ExpressionParamsShape } from "./parse-expression-ast.ts"
import type { ParseSqlStatement } from "./parse-sql-statement-dispatch.ts"
import type { SkipFailedStatement } from "./skip-statement.ts"

/**
 * SCHEMA-35: the leading words of a statement that the effect of an untyped migration step must not hold (a row
 * statement or a data change), with the keyword the message names. `(` opens a parenthesized query (#157).
 */
type EffectDataWord<Token> =
	Token extends TokenKey<infer K extends "select" | "insert" | "update" | "delete" | "replace">
		? Uppercase<K>
		: Token extends TokenIdent<infer W extends string>
			? Lowercase<W> extends "with"
				? "WITH"
				: never
			: Token extends TokenKey<"(">
				? "SELECT"
				: never

/**
 * One statement of a script. In an `effect` text (`Effect`, the `effect-only` flag) a row or data statement is
 * `dbtyper:6000` and is stepped over (SCHEMA-35); any other statement is parsed as `apply` parses it (SCHEMA-34).
 */
export type ParseStatementOrEffect<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Params extends ExpressionParamsShape,
	Effect extends boolean,
> = Effect extends false
	? ParseSqlStatement<Tokens, Db, Params>
	: [EffectDataWord<PeekToken<Tokens>>] extends [never]
		? ParseSqlStatement<Tokens, Db, Params>
		: SkipFailedStatement<
				Tokens,
				Db,
				FormatError<Errors["UNTYPED_EFFECT_DATA_STATEMENT"], [EffectDataWord<PeekToken<Tokens>>]>
			>
