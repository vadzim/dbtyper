/**
 * RUN-58: in a dialect with a schema placeholder (`schemaPlaceholder` of src/core/dialect.ts: PostgreSQL's `"$schema"`)
 * the placeholder may only name a schema, since `withSchema` replaces it at run time (RUN-54) and a table, column, type,
 * function, CTE or alias of that name would silently change name or miss the schema. A placeholder token is a schema
 * name when a `.` follows it (`"$schema".t`, `"$schema".t.c`, `"$schema".f()`), or after `SCHEMA [IF [NOT] EXISTS]`
 * (`CREATE` / `DROP` / `ALTER SCHEMA`, `SET SCHEMA`, `GRANT … ON SCHEMA`) or in a `search_path` list; any other one is
 * error 2223. Text without the placeholder (nearly every statement) costs one template match: the token walk runs only
 * when the text has it. A `defaultSchema` that is the placeholder is the same error (every unqualified name would use it).
 */
import type { DbtyperErrorShape, Errors, FormatError } from "../dbtyper-error.ts"
import type { JsqlDatabaseShape } from "../core/jsql-shapes.ts"
import type { SyntaxDialectFact } from "../core/dialect.ts"
import type { CreateParserMonad, ParserMonad, PeekToken, SkipToken } from "../lexer/parser-monad.ts"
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
				? WalkBatches<Walk<CreateParserMonad<Text, Syntax>, P, "name">, P>
				: null
	: null

/** Where the next name stands: a plain name, the name after `SCHEMA [IF [NOT] EXISTS]`, a `search_path` list. */
type Position = "name" | "schema" | "path"

/** A walk cut short after a batch of tokens: the stream and the position to go on from. */
type More<M extends ParserMonad, S extends Position> = { more: [M, S] }

/** At most 20 batches of 500 tokens; one tail-recursive walk ends at TypeScript's 1,000-step limit. */
type WalkBatches<R, P extends string, N extends unknown[] = []> =
	R extends More<infer M, infer S> ? (N["length"] extends 20 ? null : WalkBatches<Walk<M, P, S>, P, [...N, 0]>) : R

type Walk<
	M extends ParserMonad,
	P extends string,
	S extends Position,
	Steps extends unknown[] = [],
> = Steps["length"] extends 500
	? More<M, S>
	: PeekToken<M> extends infer T
		? T extends TokenIdent<P>
			? S extends "name"
				? PeekToken<SkipToken<M>> extends TokenKey<".">
					? Walk<SkipToken<M>, P, "name", [...Steps, 0]>
					: PlaceholderError
				: Walk<SkipToken<M>, P, S extends "path" ? "path" : "name", [...Steps, 0]>
			: T extends DbtyperErrorShape | { kind: "eot" }
				? null // a lexer error or the end: the parser reports what is wrong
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
					: "name"
				: S extends "path"
					? V extends ";"
						? "name"
						: "path"
					: "name"
	: "name"
