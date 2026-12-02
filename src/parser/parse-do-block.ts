import type { MonadSyntax, PeekToken, SkipToken } from "../lexer/parser-monad.ts"
import type { ParserMonad } from "../lexer/parser-monad.ts"
import type { TokenEot, TokenIdent, TokenKey, TokenString } from "../lexer/sql-lexer.ts"
import type { Whitespace } from "../lexer/sql-lexer-chars.ts"
import type { Errors } from "../dbtyper-error.ts"
import type { JsqlDatabaseShape } from "../core/jsql-shapes.ts"
import type { ParserSyntax, SingleStatementFlag } from "../core/dialect.ts"
import type { ApplyStatements } from "./parse-sql-statement.ts"
import type { DdlMarker } from "./parse-sql-statement-other.ts"
import type { ParseSkipStatement } from "./skip-statement.ts"

/**
 * `DO $tag$ … $tag$ [LANGUAGE plpgsql]` (PostgreSQL), `Tokens` at `DO`. A body of the idempotent shape
 * `BEGIN <statement>; … EXCEPTION WHEN duplicate_object THEN null; END` is unwrapped (PGT-42): its statements are applied
 * as at the top level of the migration; when the first error is one PostgreSQL raises as `duplicate_object` (a type or
 * an enum label that already exists) the block changes nothing, as PostgreSQL rolls it back into its handler. Any other
 * DO block is skipped (PGT-21).
 */
export type ParseDoBlock<Tokens extends ParserMonad, Db extends JsqlDatabaseShape> =
	SkipToken<Tokens> extends infer R1 extends ParserMonad
		? PeekToken<R1> extends TokenString<infer Body extends string>
			? [DoBlockEnd<SkipToken<R1>>] extends [infer R2 extends ParserMonad]
				? IdempotentBody<Body> extends [infer Inner extends string]
					? ApplyDoBody<
							R2,
							Db,
							Inner,
							Exclude<Extract<MonadSyntax<Tokens>, ParserSyntax>, SingleStatementFlag>
						>
					: ParseSkipStatement<Tokens, Db>
				: ParseSkipStatement<Tokens, Db>
			: ParseSkipStatement<Tokens, Db>
		: never

/** After the body: an optional `LANGUAGE plpgsql`, then `;` (skipped) or the end of the text; else `never`. */
type DoBlockEnd<Tokens extends ParserMonad> =
	PeekToken<Tokens> extends TokenIdent<infer W extends string> | TokenKey<infer W extends string>
		? Lowercase<W> extends "language"
			? DoBlockEnd<SkipToken<SkipToken<Tokens>>>
			: W extends ";"
				? SkipToken<Tokens>
				: never
		: PeekToken<Tokens> extends TokenKey<";">
			? SkipToken<Tokens>
			: PeekToken<Tokens> extends TokenEot
				? Tokens
				: never

/** The errors PostgreSQL raises as `duplicate_object` (SQLSTATE 42710) that dbtyper reports. */
type DuplicateObjectCode = Errors["TYPE_ALREADY_EXISTS_USE_IF_NOT_EXISTS" | "ENUM_VALUE_ALREADY_EXISTS"]["code"]

type ApplyDoBody<
	Rest extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Inner extends string,
	Syntax extends ParserSyntax,
> =
	ApplyStatements<Db, Inner, null, Syntax> extends [infer NewDb extends JsqlDatabaseShape, infer Err, ...unknown[]]
		? Err extends null
			? [Rest, NewDb, DdlMarker]
			: Err extends { __sql_parser_error_code__: DuplicateObjectCode }
				? [Rest, Db, DdlMarker]
				: [Rest, Db, Err]
		: never

/** `[inner statements]` when the body is `BEGIN <inner> EXCEPTION WHEN duplicate_object THEN null; END`, else `never`. */
type IdempotentBody<Body extends string> =
	AfterWord<TrimStart<Body>, "begin" | "BEGIN" | "Begin"> extends infer After extends string
		? After extends `${Whitespace}${string}`
			? SplitAtException<After, "exception" | "EXCEPTION" | "Exception">
			: never
		: never

/** The text after `Word` (one of its spellings) at the start of `S`. */
type AfterWord<S extends string, Word extends string> = Word extends unknown
	? S extends `${Word}${infer After}`
		? After
		: never
	: never

/** Splits at the first `EXCEPTION` (in one of its spellings) whose handler is `WHEN duplicate_object THEN null; END`. */
type SplitAtException<S extends string, Word extends string> = Word extends unknown
	? S extends `${infer Inner}${Word}${infer Tail}`
		? DuplicateObjectHandler<Inner, Tail>
		: never
	: never

type DuplicateObjectHandler<Inner extends string, Tail extends string> =
	NoWhitespace<Lowercase<Tail>> extends "whenduplicate_objectthennull;end" | "whenduplicate_objectthennull;end;"
		? Inner extends `${string};${string}`
			? [Inner]
			: never
		: never

type TrimStart<S extends string> = S extends `${Whitespace}${infer R}` ? TrimStart<R> : S

type NoWhitespace<S extends string, Acc extends string = ""> = S extends `${infer C}${infer R}`
	? C extends Whitespace
		? NoWhitespace<R, Acc>
		: NoWhitespace<R, `${Acc}${C}`>
	: Acc
