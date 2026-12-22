// PARAM-Q2: a parameter written in a query that was given no parameters argument is read by the lexer or the parser as
// an unexpected token (the parameter style is only on where values are passed, ParamsDriverConfig); the message then
// says the argument is missing instead of leaving the writer to wonder what is wrong with `:id`. Error path only
// (ERR-21, P-12): applied where an error becomes text (src/core/error-statement.ts).
import type { LexerFeatures } from "../lexer/sql-lexer.ts"
import type { NonZeroDigit, TokenChar } from "../lexer/sql-lexer-chars.ts"
import type { DbtyperErrorShape, ErrorPlace, Errors, FormatError, WithPlaceOf } from "../dbtyper-error.ts"
import type { Dialects } from "./dialect.ts"
import type { DriverConfig } from "./sql-driver.ts"

/** The parameter styles a query's syntax may carry. */
type ParamStyles = Extract<LexerFeatures, "named-params" | "indexed-params" | "question-params">

/**
 * `E` as 1007 naming a parameter (`:id`, `$1`, `?`) when the query was given no parameters argument and `E` is the
 * unexpected token that parameter is read as; else `E`. A migration (`apply`, `forQuery: false`) has no parameters
 * argument, and a call that passed values (any style on) is a wrong-style error, which stays as it is (PARAM-3).
 */
export type MissingParamsError<
	E extends DbtyperErrorShape,
	Config extends DriverConfig,
	Syntax extends string,
> = E["__sql_parser_error_code__"] extends Errors["UNEXPECTED_TOKEN"]["code"]
	? Config extends { forQuery: false }
		? E
		: [Extract<Syntax, ParamStyles>] extends [never]
			? E["__sql_parser_error__"] extends `${string}: ${infer T}`
				? IsParamToken<T, E, Dialects[Config["dialect"]]["lexer"]["questionParams"]> extends true
					? WithPlaceOf<
							E,
							FormatError<Errors["UNEXPECTED_TOKEN"], [`${T}; the parameters argument is missing`]>
						>
					: E
				: E
			: E
	: E

/** Is the unexpected token `T` the start of a parameter: `:name` (a name straight after the `:`), `$1`, `?`. */
type IsParamToken<T extends string, E, QuestionParams> = T extends ":"
	? E extends ErrorPlace<infer At extends string>
		? At extends `${TokenChar}${string}`
			? true
			: false
		: false
	: T extends `$${NonZeroDigit}${string}`
		? true
		: T extends "?"
			? QuestionParams extends true
				? true
				: false
			: false
