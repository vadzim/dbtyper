/**
 * RUN-58: in a dialect with a schema placeholder (`schemaPlaceholder` of src/core/dialect.ts: PostgreSQL's `"$schema"`)
 * the placeholder may only name a schema, since `withSchema` replaces it at run time (RUN-54) and a table, column, type,
 * function, CTE or alias of that name would silently change name or miss the schema. A placeholder token is a schema
 * name when a `.` follows it (`"$schema".t`, `"$schema".t.c`, `"$schema".f()`), or after `SCHEMA [IF [NOT] EXISTS]`
 * (`CREATE` / `DROP` / `ALTER SCHEMA`, `SET SCHEMA`, `GRANT … ON SCHEMA`; a comma after that name starts the next one, as in
 * `DROP SCHEMA a, "$schema"`) or in a `search_path` list; any other one is
 * error 2223. Text without the placeholder (nearly every statement) costs one template match: the token walk runs only
 * when the text has it. A `defaultSchema` that is the placeholder is the same error (every unqualified name would use it).
 */
import type { DbtyperErrorShape, Errors, FormatError } from "../dbtyper-error.ts"
import type { JsqlDatabaseShape } from "../core/jsql-shapes.ts"
import type { SyntaxDialectFact } from "../core/dialect.ts"
import type { CreateParserMonad, ErrorAt, ParserMonad, PeekToken, SkipToken } from "../lexer/parser-monad.ts"
import type { TokenIdent, TokenKey } from "../lexer/sql-lexer.ts"

type PlaceholderError = FormatError<Errors["SCHEMA_PLACEHOLDER_NAMES_ONLY_A_SCHEMA"], []>

/** The error of RUN-58 for this text, or `null`. */
export type SchemaPlaceholderError<Db extends JsqlDatabaseShape, Text extends string, Syntax extends string> = [
	SyntaxDialectFact<Syntax, "schemaPlaceholder">,
] extends [infer P extends string]
	? [P] extends [never]
		? null
		: Db["defaultSchema"] extends P
			? PlaceholderError
			: Text extends `${string}"${P}"${string}`
				? WalkBatches<CreateParserMonad<Text, Syntax>, P, "name"> extends [
						infer _Rest extends ParserMonad,
						infer E,
					]
					? E
					: null
				: null
	: null

/**
 * Where the next name stands: a plain name, the name after `SCHEMA [IF [NOT] EXISTS]`, the token after such a name
 * (a `,` makes the next one a schema name again, `DROP SCHEMA a, b`), a `search_path` list.
 */
type Position = "name" | "schema" | "after" | "path"

/**
 * At most 20 batches of 500 tokens (one tail-recursive walk ends at TypeScript's 1,000-step limit). A walk returns the
 * stream where it stopped and a {@link Position} when it was cut short (go on from there), else the error or `null`
 * (the end of the text, or a lexer error the parser reports).
 */
type WalkBatches<M extends ParserMonad, P extends string, S extends Position, N extends unknown[] = []> =
	Walk<M, P, S> extends [infer Rest extends ParserMonad, infer Outcome]
		? Outcome extends Position
			? N["length"] extends 20
				? [Rest, null]
				: WalkBatches<Rest, P, Outcome, [...N, 0]>
			: [Rest, Outcome]
		: never

type Walk<
	M extends ParserMonad,
	P extends string,
	S extends Position,
	Steps extends unknown[] = [],
> = Steps["length"] extends 500
	? [M, S]
	: PeekToken<M> extends infer T
		? T extends TokenIdent<P>
			? S extends "name" | "after"
				? SkipToken<M> extends infer Next extends ParserMonad
					? PeekToken<Next> extends TokenKey<".">
						? Walk<Next, P, "name", [...Steps, 0]>
						: [Next, ErrorAt<PlaceholderError, PeekToken<M, "place">>] // ERR-13: at the placeholder (#393)
					: never
				: Walk<
						SkipToken<M>,
						P,
						S extends "path" ? "path" : S extends "schema" ? "after" : "name",
						[...Steps, 0]
					>
			: T extends DbtyperErrorShape | { kind: "eot" }
				? [M, null] // a lexer error or the end: the parser reports what is wrong
				: Walk<SkipToken<M>, P, NextPosition<T, S>, [...Steps, 0]>
		: never

type NextPosition<T, S extends Position> = T extends { value: infer V }
	? V extends "schema"
		? "schema"
		: V extends "search_path"
			? "path"
			: S extends "schema"
				? V extends "if" | "not" | "exists"
					? "schema"
					: "after"
				: S extends "after"
					? V extends ","
						? "schema"
						: "name"
					: S extends "path"
						? V extends ";"
							? "name"
							: "path"
						: "name"
	: "name"
