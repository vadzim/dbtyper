// EREG-5, ERR-16, ERR-19: the statement an error is reported in, read again from the statement loop's cached parses
// on the error path only (a valid query pays nothing for it, ERR-21), and the error text with its place.
import type {
	PeekToken,
	SkipToken,
	CreateParserMonad,
	ParserMonad,
	TokenEotWithDialectError,
} from "../lexer/parser-monad.ts"
import type { EffectOnlyFlag, ParserSyntax, ParserSyntaxOf, PlaceNamesFlag, SingleStatementFlag } from "./dialect.ts"
import type { TokenEot, TokenKey } from "../lexer/sql-lexer.ts"
import type {
	DbtyperErrorShape,
	ErrorPlace,
	ErrorPlaceFrom,
	StatementPlace,
	WithPlaceOf,
	UnexpectedWordCodes,
	WithSuggestion,
	NamePlacedCodes,
	NoPlaceCodes,
	OperandPlacedCodes,
} from "../dbtyper-error.ts"
import type { JsqlDatabaseShape } from "./jsql-shapes.ts"
import type { EmptyExpressionParams, ExpressionParamsShape } from "../parser/parse-expression-ast.ts"
import type { Inc } from "./type-utils.ts"
import type { NumberCount } from "./text-measure.ts"
import type { StatementEnd } from "../parser/skip-statement.ts"
import type { ParseStatementOrEffect } from "../parser/effect-statement.ts"
import type { ApplyParsedStatements } from "../parser/parse-sql-statement.ts"
import type { DriverConfig } from "./sql-driver.ts"
import type { ErrorText } from "./error-place-text.ts"
import type { ExpressionPlaced } from "../parser/expression-place.ts"
import type { UnexpectedWordError } from "../parser/unexpected-word.ts"
import type { ReadAgainAs } from "./param-probe.ts"
import type { MissingParamsError } from "./missing-params-hint.ts"

/**
 * ERR-16, ERR-19: the statement an error is reported in: the one the parser found it in, else, for an error found
 * after parsing that is about the last statement as a whole (`AboutLast`: 3501, CORE-14), the last one. An
 * other-dialect or lexer error the token reader recorded is reported before every parser error (DSEL-5, DSEL-6), so
 * its statement is the one it was read in (ERR-17, ERR-18), not the one of the first parser error. #393: an error
 * found outside the statement loop that has a place (RUN-58's 2223) is in the statement that holds that place.
 */
type StatementOfError<
	Db extends JsqlDatabaseShape,
	Stmt extends string,
	Params extends ExpressionParamsShape | null,
	Syntax extends ParserSyntax,
	AboutLast extends boolean,
	E = null,
> =
	ErrorStatement<Db, Stmt, Params, Syntax> extends [infer End, infer S]
		? End extends TokenEotWithDialectError
			? StatementWalk<
					CreateParserMonad<Stmt, Syntax>,
					Db,
					LoopParams<Params>,
					EffectOf<Syntax>,
					"recorded"
				> extends [infer _Rest extends ParserMonad, infer Found extends StatementPlace | null]
				? Found
				: null
			: S extends StatementPlace
				? S
				: AboutLast extends true
					? StatementWalk<
							CreateParserMonad<Stmt, Syntax>,
							Db,
							LoopParams<Params>,
							EffectOf<Syntax>,
							"last"
						> extends [infer _Rest extends ParserMonad, infer Found extends StatementPlace | null]
						? Found
						: null
					: E extends ErrorPlace<infer At extends string>
						? StatementWalk<
								CreateParserMonad<Stmt, Syntax>,
								Db,
								LoopParams<Params>,
								EffectOf<Syntax>,
								{ at: At }
							> extends [infer _Rest extends ParserMonad, infer Found extends StatementPlace | null]
							? Found
							: null
						: null
		: null

type LoopParams<Params extends ExpressionParamsShape | null> = Params extends null ? EmptyExpressionParams : Params

type EffectOf<Syntax extends ParserSyntax> = [Extract<Syntax, EffectOnlyFlag>] extends [never] ? false : true

/**
 * ERR-13: the text of error `E` with its place (src/core/error-place-text.ts). An error found after parsing has no
 * place of its own yet (ERR-Q10 A, #384: a name of the parsed statement keeps none, ERR-21); the text is parsed again
 * with `place-names`, and the same error found there gives its place, and its suggestion (ERR-24, `WithSuggestion`).
 * ERR-23: an error at the token a parse stopped at is read again for the word that caused it (`UnexpectedWordError`).
 * ERR-21 (#371): the first test is for TypeScript, which takes the constraint of the generic parameter type of
 * `db.query(sql, params)` (src/core/sql-database.ts) by reading `CheckSqlValid` with `Stmt` = `string`: without it
 * that read walked all of this, once per database type, about 1,600 instantiations (50 per query in `npm run bench:query`).
 */
export type PlacedErrorText<
	E extends DbtyperErrorShape,
	Config extends DriverConfig,
	Db extends JsqlDatabaseShape,
	Stmt extends string,
	Params extends ExpressionParamsShape | null,
	AboutLast extends boolean,
> = string extends Stmt // a text that is no literal has no place (and see the comment above)
	? E extends unknown
		? `error [dbtyper:${E["__sql_parser_error_code__"]}]: ${E["__sql_parser_error__"]}`
		: never
	: E["__sql_parser_error_code__"] extends NoPlaceCodes // ERR-19, ERR-Q20: 3506 points at no token, not at the statement
		? `error [dbtyper:${E["__sql_parser_error_code__"]}]: ${E["__sql_parser_error__"]}`
		: StatementOfError<Db, Stmt, Params, ParserSyntaxOf<Config>, AboutLast, E> extends infer S
			? OperandPlaceless<E, Db, Stmt, Params, ParserSyntaxOf<Config>, S> extends true
				? `error [dbtyper:${E["__sql_parser_error_code__"]}]: ${E["__sql_parser_error__"]}`
				: ErrorText<
						MissingParamsError<
							UnexpectedWordError<
								WithSuggestion<
									E extends ErrorPlace | ErrorPlaceFrom
										? E
										: NamePlaced<E, Db, Stmt, Params, ParserSyntaxOf<Config>, S>
								>,
								S,
								ParserSyntaxOf<Config>
							>,
							Config,
							ParserSyntaxOf<Config>
						>,
						Stmt,
						ParserSyntaxOf<Config>,
						S
					>
			: never

/**
 * ERR-23 for an error of the parser as `GetQueryError` returns it (RUN-61, no text): the same word read again as in
 * {@link PlacedErrorText}, so the code and message are the ones the error text shows. Error path only.
 */
export type ParserErrorReadAgain<
	E extends DbtyperErrorShape,
	Config extends DriverConfig,
	Db extends JsqlDatabaseShape,
	Stmt extends string,
	Params extends ExpressionParamsShape | null,
> = E["__sql_parser_error_code__"] extends UnexpectedWordCodes // the statement is read again for these only
	? UnexpectedWordError<E, StatementOfError<Db, Stmt, Params, ParserSyntaxOf<Config>, false>, ParserSyntaxOf<Config>>
	: E

/**
 * ERR-19: is `E` an error placed at its operand (2501) that the type check gives no place, so that its text has none
 * (the statement's first word is never a place for it).
 */
type OperandPlaceless<
	E extends DbtyperErrorShape,
	Db extends JsqlDatabaseShape,
	Text extends string,
	Params extends ExpressionParamsShape | null,
	Syntax extends ParserSyntax,
	S,
> = E["__sql_parser_error_code__"] extends OperandPlacedCodes
	? E extends ErrorPlace | ErrorPlaceFrom
		? false
		: NamePlaced<E, Db, Text, Params, Syntax, S> extends ErrorPlace | ErrorPlaceFrom
			? false
			: true
	: false

/**
 * `E` with the place of the same error (its code; a hint aside, ERR-25) found in the run with `place-names` of its
 * statement `S`.
 */
type NamePlaced<
	E extends DbtyperErrorShape,
	Db extends JsqlDatabaseShape,
	Text extends string,
	Params extends ExpressionParamsShape | null,
	Syntax extends ParserSyntax,
	S,
> = [E["__sql_parser_error_code__"], ExpressionPlaced<E["__sql_parser_error_code__"]>] extends
	[NamePlacedCodes, unknown] | [unknown, true]
	? PlacedRun<Db, Text, Params, Syntax, S> extends infer Placed extends DbtyperErrorShape & ErrorPlace
		? Placed["__sql_parser_error_code__"] extends
				E["__sql_parser_error_code__"] | (E extends ReadAgainAs<infer C> ? C : never)
			? WithPlaceOf<Placed, E>
			: E
		: E
	: E

/**
 * #384: the error of statement `S` read again with `place-names` (names keep their place), `null` when that run finds
 * none; on the error path only. #393: only the statement the error is in is read again, from a text that reads as it and
 * with the schema before it, which the statement loop keeps with the error (`FirstErrorStatement`,
 * src/parser/statement-errors.ts): a run over the whole text cost a parse of every statement before it too (+485k
 * instantiations for an error in the 101st statement). The whole text is read again when the statement's first token
 * has no text, and with `?` parameters (SQLT-30) in the text: they are numbered from the start of the text.
 */
type PlacedRun<
	Db extends JsqlDatabaseShape,
	Text extends string,
	Params extends ExpressionParamsShape | null,
	Syntax extends ParserSyntax,
	S,
> = S extends { db: infer StartDb extends JsqlDatabaseShape; from: infer From extends string }
	? ["question-params" extends Syntax ? (Text extends `${string}?${string}` ? true : false) : false] extends [false]
		? StatementRun<From, StartDb, Params, Syntax>
		: TextRun<Db, Text, Params, Syntax>
	: TextRun<Db, Text, Params, Syntax>

/** #393: the error of the one statement at the start of `From`, read with `place-names` (`null`: none). */
type StatementRun<
	From extends string,
	Db extends JsqlDatabaseShape,
	Params extends ExpressionParamsShape | null,
	Syntax extends ParserSyntax,
> =
	ParseStatementOrEffect<
		CreateParserMonad<From, Syntax | PlaceNamesFlag>,
		Db,
		LoopParams<Params>,
		EffectOf<Syntax>
	> extends [infer _Rest extends ParserMonad, unknown, infer Err extends DbtyperErrorShape]
		? Err
		: null

/** #384: the error of the statement loop run again over the whole of `Text` with `place-names`, `null`: none. */
type TextRun<
	Db extends JsqlDatabaseShape,
	Text extends string,
	Params extends ExpressionParamsShape | null,
	Syntax extends ParserSyntax,
> =
	ApplyParsedStatements<
		CreateParserMonad<Text, Syntax | PlaceNamesFlag>,
		Db,
		Params extends null ? EmptyExpressionParams : Params,
		null,
		null,
		[Extract<Syntax, SingleStatementFlag>] extends [never] ? false : true,
		[Extract<Syntax, EffectOnlyFlag>] extends [never] ? false : true
	> extends [infer _Rest extends ParserMonad, unknown, infer Err extends DbtyperErrorShape, unknown, unknown]
		? Err
		: null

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
	> extends [infer Rest extends ParserMonad, unknown, unknown, unknown, infer S extends StatementPlace | null]
		? [PeekToken<Rest>, S]
		: null

/**
 * ERR-19, ERR-16: a statement of the text found by walking the statements again with the parses the loop made
 * (cached), on the error path only: with `Goal` `"last"` the last statement (an error found after parsing that is
 * about it as a whole: 3501, CORE-14); with `"recorded"` the first statement whose tokens hold the recorded
 * other-dialect or lexer error (ERR-17, ERR-18). A text of more than {@link StatementWalkLimit} statements gets `null`
 * (no statement: the place of a recorded error is still found in the whole text).
 */
type StatementWalk<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Params extends ExpressionParamsShape,
	Effect extends boolean,
	Goal extends "last" | "recorded" | { at: string },
	Last extends StatementPlace | null = null,
	Count extends number = 0,
> = Count extends StatementWalkLimit
	? [Tokens, null]
	: PeekToken<Tokens> extends TokenEot
		? [Tokens, Last]
		: PeekToken<Tokens> extends TokenKey<";">
			? StatementWalk<SkipToken<Tokens>, Db, Params, Effect, Goal, Last, Count>
			: ParseStatementOrEffect<Tokens, Db, Params, Effect> extends [
						infer Stopped extends ParserMonad,
						infer NewDB extends JsqlDatabaseShape,
						unknown,
				  ]
				? // a statement ends at its `;` only, not where a failed parse stopped (#388)
					StatementEnd<Stopped, PeekToken<Tokens, "stream">> extends [infer Rest extends ParserMonad, null]
					? StatementPlace<
							PeekToken<Tokens, "place">["after"],
							PeekToken<Rest, "place">,
							NumberCount<Count>
						> extends infer S
						? [Goal, PeekToken<Rest, "recorded">] extends ["recorded", DbtyperErrorShape]
							? [Rest, S]
							: HoldsPlace<Goal, S> extends true
								? [Rest, S]
								: StatementWalk<
										Rest,
										NewDB,
										Params,
										Effect,
										Goal,
										S extends StatementPlace ? S : null,
										Inc<Count>
									>
						: never
					: never
				: never

/** #393: does statement `S` hold the place of goal `{ at }` (the text after a token of it). */
type HoldsPlace<Goal, S> = Goal extends { at: infer At extends string }
	? S extends StatementPlace<infer SAt, infer Next>
		? SAt extends `${string}${At}`
			? At extends `${string}${Next["after"]}`
				? true
				: false
			: false
		: false
	: false

/** Statements walked at most (`Inc` counts to 199). */
type StatementWalkLimit = 190
