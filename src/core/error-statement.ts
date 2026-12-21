// EREG-5, ERR-16, ERR-19: the statement an error is reported in, read again from the statement loop's cached parses
// on the error path only (a valid query pays nothing for it, ERR-21), and the error text with its place.
import type { PeekToken, SkipToken, CreateParserMonad, ParserMonad } from "../lexer/parser-monad.ts"
import type { EffectOnlyFlag, ParserSyntax, ParserSyntaxOf, SingleStatementFlag } from "./dialect.ts"
import type { TokenEot, TokenKey } from "../lexer/sql-lexer.ts"
import type { DbtyperErrorShape, StatementPlace } from "../dbtyper-error.ts"
import type { JsqlDatabaseShape } from "./jsql-shapes.ts"
import type { EmptyExpressionParams, ExpressionParamsShape } from "../parser/parse-expression.ts"
import type { Inc } from "./type-utils.ts"
import type { ParseStatementOrEffect } from "../parser/effect-statement.ts"
import type { ApplyParsedStatements } from "../parser/parse-sql-statement.ts"
import type { DriverConfig } from "./sql-driver.ts"
import type { ErrorText } from "./error-place-text.ts"

/**
 * ERR-16, ERR-19: the statement an error is reported in: the one the parser found it in, else, for an error found
 * after parsing that is about the last statement as a whole (`AboutLast`: 3501, CORE-14), the last one.
 */
type StatementOfError<
	Db extends JsqlDatabaseShape,
	Stmt extends string,
	Params extends ExpressionParamsShape | null,
	Syntax extends ParserSyntax,
	AboutLast extends boolean,
> =
	ErrorStatement<Db, Stmt, Params, Syntax> extends infer S extends StatementPlace
		? S
		: AboutLast extends true
			? LastStatement<Db, Stmt, Params, Syntax>
			: null

/** ERR-13: the text of error `E` with its place (src/core/error-place-text.ts). */
export type PlacedErrorText<
	E extends DbtyperErrorShape,
	Config extends DriverConfig,
	Db extends JsqlDatabaseShape,
	Stmt extends string,
	Params extends ExpressionParamsShape | null,
	AboutLast extends boolean,
> = ErrorText<E, Stmt, ParserSyntaxOf<Config>, StatementOfError<Db, Stmt, Params, ParserSyntaxOf<Config>, AboutLast>>

/**
 * EREG-5, ERR-16: the statement of the error `ApplyStatements` reports (`null`: none), for its error text
 * (src/core/error-place-text.ts). The same run of the loop as in `ApplyStatements` (src/parser/parse-sql-statement.ts) (the same arguments:
 * TypeScript has it cached), read on the error path only, so that a valid query pays nothing for it (ERR-21).
 */
type ErrorStatement<
	Db extends JsqlDatabaseShape,
	Text extends string,
	Params extends ExpressionParamsShape | null,
	Syntax extends ParserSyntax,
> =
	ApplyParsedStatements<
		CreateParserMonad<Text, Syntax>,
		Db,
		Params extends null ? EmptyExpressionParams : Params,
		null,
		null,
		[Extract<Syntax, SingleStatementFlag>] extends [never] ? false : true,
		[Extract<Syntax, EffectOnlyFlag>] extends [never] ? false : true
	> extends [infer _Rest extends ParserMonad, unknown, unknown, unknown, infer S extends StatementPlace | null]
		? S
		: null

/**
 * ERR-19: the last statement of the text, for an error found after parsing that is about it as a whole (3501,
 * CORE-14). The statements are walked again with the parses the loop made (cached), on the error path only; a text of
 * more than {@link LastStatementWalk} statements gets `null` (no place).
 */
type LastStatement<
	Db extends JsqlDatabaseShape,
	Text extends string,
	Params extends ExpressionParamsShape | null,
	Syntax extends ParserSyntax,
> =
	WalkToLastStatement<
		CreateParserMonad<Text, Syntax>,
		Db,
		Params extends null ? EmptyExpressionParams : Params,
		[Extract<Syntax, EffectOnlyFlag>] extends [never] ? false : true,
		null
	> extends [infer _Rest extends ParserMonad, infer S extends StatementPlace | null]
		? S
		: null

/** Statements walked at most (`Inc` counts to 199). */
type LastStatementWalk = 190

/** `[the stream at the end, the last statement]`, walking the statements as the statement loop does. */
type WalkToLastStatement<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Params extends ExpressionParamsShape,
	Effect extends boolean,
	Last extends StatementPlace | null,
	Count extends number = 0,
> = Count extends LastStatementWalk
	? [Tokens, null]
	: PeekToken<Tokens> extends TokenEot
		? [Tokens, Last]
		: PeekToken<Tokens> extends TokenKey<";">
			? WalkToLastStatement<SkipToken<Tokens>, Db, Params, Effect, Last, Count>
			: ParseStatementOrEffect<Tokens, Db, Params, Effect> extends [
						infer Rest extends ParserMonad,
						infer NewDB extends JsqlDatabaseShape,
						unknown,
				  ]
				? WalkToLastStatement<
						Rest,
						NewDB,
						Params,
						Effect,
						StatementPlace<PeekToken<Tokens, "place">["after"], PeekToken<Rest, "place">, [0, Count]>,
						Inc<Count>
					>
				: never
