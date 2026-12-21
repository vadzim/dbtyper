import type { PeekToken, SkipToken } from "../lexer/parser-monad.ts"
import type { ParserMonad } from "../lexer/parser-monad.ts"
import type { TokenEot, TokenKey, TokenString } from "../lexer/sql-lexer.ts"
import type { Whitespace } from "../lexer/sql-lexer-chars.ts"
import type { Errors, FormatError } from "../dbtyper-error.ts"
import type { JsqlDatabaseShape } from "../core/jsql-shapes.ts"
import type { DbDialectSyntax } from "../core/dialect.ts"
import type { ApplyDoBodyStatements } from "./parse-sql-statement.ts"
import type { CreateParserMonad } from "../lexer/parser-monad.ts"
import type { DdlMarker } from "./parse-sql-statement-other.ts"
import type { ParseSkipStatement, SkipFailedStatement } from "./skip-statement.ts"
import type { DoBodySchemaChanges } from "./parse-do-block-ddl.ts"

/**
 * `DO $tag$ … $tag$ [LANGUAGE plpgsql]` (PostgreSQL), `Tokens` at `DO`. A body of the idempotent shape
 * `BEGIN <statement>; … EXCEPTION WHEN duplicate_object THEN null; END` is unwrapped (PGT-42): its statements are applied
 * as at the top level of the migration; when the first error is one PostgreSQL raises as `duplicate_object` (a type or
 * an enum label that already exists) the block changes nothing, as PostgreSQL rolls it back into its handler. Any other
 * DO block that changes the schema is 1938 (PGT-43: skipping it would leave a wrong schema); the rest is skipped (PGT-21).
 */
export type ParseDoBlock<Tokens extends ParserMonad, Db extends JsqlDatabaseShape> =
	SkipToken<Tokens> extends infer R1 extends ParserMonad
		? PeekToken<R1> extends TokenString<infer Body extends string>
			? IdempotentBodyOrNull<Body> extends [infer Inner extends string]
				? SkipToken<R1> extends infer R2 extends ParserMonad
					? DoBlockEnd<R2, Db, Inner>
					: never
				: [DoBodySchemaChanges<Body>] extends [never]
					? ParseSkipStatement<R1, Db> // PGT-21
					: SkipFailedStatement<R1, Db, DoBlockError<DoBodySchemaChanges<Body>>> // PGT-43
			: ParseSkipStatement<R1, Db>
		: never

/** PGT-43: the error of a DO block that changes the schema in a way dbtyper cannot follow; `Found`: the phrases found. */
type DoBlockError<Found extends string> = FormatError<Errors["DO_BLOCK_CHANGES_SCHEMA"], [JoinPhrases<Found>]>

/** The phrases in a fixed order, joined by `, `. */
type JoinPhrases<Found extends string> = PhraseOrder extends infer Order extends readonly string[]
	? JoinIn<Order, Found>
	: never

type PhraseOrder = [
	"CREATE TABLE",
	"CREATE TYPE",
	"CREATE VIEW",
	"CREATE SCHEMA",
	"ALTER TABLE",
	"ALTER TYPE",
	"ALTER VIEW",
	"ALTER SCHEMA",
	"DROP TABLE",
	"DROP TYPE",
	"DROP VIEW",
	"DROP SCHEMA",
]

type JoinIn<Order extends readonly string[], Found extends string, Acc extends string = ""> = Order extends readonly [
	infer H extends string,
	...infer T extends readonly string[],
]
	? H extends Found
		? JoinIn<T, Found, Acc extends "" ? H : `${Acc}, ${H}`>
		: JoinIn<T, Found, Acc>
	: Acc

/** After the body: an optional `LANGUAGE plpgsql`, then `;` or the end of the text; anything else skips the statement. */
type DoBlockEnd<Tokens extends ParserMonad, Db extends JsqlDatabaseShape, Inner extends string> =
	PeekToken<Tokens> extends { kind: "ident" | "key"; value: infer W extends string }
		? Lowercase<W> extends "language"
			? SkipToken<Tokens> extends infer R1 extends ParserMonad
				? SkipToken<R1> extends infer R2 extends ParserMonad
					? DoBlockEnd<R2, Db, Inner>
					: never
				: never
			: W extends ";"
				? SkipToken<Tokens> extends infer R1 extends ParserMonad
					? ApplyDoBody<R1, Db, Inner>
					: never
				: ParseSkipStatement<Tokens, Db>
		: PeekToken<Tokens> extends TokenKey<";"> | TokenEot
			? SkipToken<Tokens> extends infer R1 extends ParserMonad
				? ApplyDoBody<R1, Db, Inner>
				: never
			: ParseSkipStatement<Tokens, Db>

/** The errors PostgreSQL raises as `duplicate_object` (SQLSTATE 42710) that dbtyper reports. */
type DuplicateObjectCode = Errors["TYPE_ALREADY_EXISTS_USE_IF_NOT_EXISTS" | "ENUM_VALUE_ALREADY_EXISTS"]["code"]

type ApplyDoBody<Rest extends ParserMonad, Db extends JsqlDatabaseShape, Inner extends string> =
	ApplyDoBodyStatements<CreateParserMonad<Inner, DbDialectSyntax<Db>>, Db> extends [
		infer _BodyRest extends ParserMonad,
		infer NewDb extends JsqlDatabaseShape,
		infer Err,
		infer _Result,
	]
		? Err extends null
			? [Rest, NewDb, DdlMarker]
			: Err extends { __sql_parser_error_code__: DuplicateObjectCode }
				? [Rest, Db, DdlMarker]
				: [Rest, Db, Err]
		: never

type IdempotentBodyOrNull<Body extends string> = [IdempotentBody<Body>] extends [never] ? null : IdempotentBody<Body>

/**
 * `[inner statements]` when the body is `BEGIN <inner> EXCEPTION WHEN duplicate_object THEN null; END` in any case,
 * else `never`. Read from its last two `;`-separated parts, so an `exception` inside the statements does not matter.
 */
type IdempotentBody<Body extends string> =
	LastTwoParts<TrimEndOf<Body>> extends [
		infer Pre extends string,
		infer Handler extends string,
		infer End extends string,
	]
		? [NoWhitespace<Lowercase<Handler>>, NoWhitespace<Lowercase<End>>] extends [
				"exceptionwhenduplicate_objectthennull",
				"end",
			]
			? AfterBegin<TrimStart<Pre>>
			: never
		: never

/** `[before, second-last part, last part]` of a text split at `;` (`before` ends with its `;`). */
type LastTwoParts<S extends string, Pre extends string = ""> = S extends `${infer A};${infer B}`
	? B extends `${string};${string}`
		? LastTwoParts<B, `${Pre}${A};`>
		: [Pre, A, B]
	: never

/** The text after a leading `BEGIN` (any case) and a whitespace, as `[text]`; `never` without one. */
type AfterBegin<S extends string> = S extends `${infer C1}${infer C2}${infer C3}${infer C4}${infer C5}${infer R}`
	? Lowercase<`${C1}${C2}${C3}${C4}${C5}`> extends "begin"
		? R extends `${Whitespace}${string}`
			? R extends `${string};${string}`
				? [R]
				: never
			: never
		: never
	: never

/** `S` without trailing whitespace and `;`. */
type TrimEndOf<S extends string> = S extends `${infer P}${Whitespace | ";"}` ? TrimEndOf<P> : S

type TrimStart<S extends string> = S extends `${Whitespace}${infer R}` ? TrimStart<R> : S

type NoWhitespace<S extends string, Acc extends string = ""> = S extends `${infer C}${infer R}`
	? C extends Whitespace
		? NoWhitespace<R, Acc>
		: NoWhitespace<R, `${Acc}${C}`>
	: Acc
