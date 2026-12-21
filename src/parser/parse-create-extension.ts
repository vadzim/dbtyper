/**
 * `CREATE EXTENSION [IF NOT EXISTS] name [WITH] [SCHEMA s] [VERSION v] [CASCADE]` (PGT-21, PGT-55): skipped, but the
 * name of a typed extension (`vector`) is recorded in the state, so its types are known to the later statements.
 * DROP EXTENSION stays skipped.
 */
import type { JsqlDatabaseShape } from "../core/jsql-shapes.ts"
import type { DbWithExtension } from "../core/dialect-extensions.ts"
import type { ParserMonad, PeekToken, SkipToken } from "../lexer/parser-monad.ts"
import type { ParseSkipStatement } from "./skip-statement.ts"

/** At the token after `EXTENSION`. */
export type ParseCreateExtension<Tokens extends ParserMonad, Db extends JsqlDatabaseShape> =
	ExtensionNameStart<Tokens> extends infer R extends ParserMonad
		? PeekToken<R> extends { kind: "ident" | "key"; value: infer Name extends string }
			? ParseSkipStatement<R, Db> extends [infer After, infer _, infer Res]
				? DbWithExtension<Db, Lowercase<Name>> extends infer NewDb extends JsqlDatabaseShape
					? [After, NewDb, Res]
					: never
				: never
			: ParseSkipStatement<R, Db>
		: never

/** Past `IF NOT EXISTS`. */
type ExtensionNameStart<Tokens extends ParserMonad> =
	PeekToken<Tokens> extends { value: "if" }
		? SkipToken<Tokens> extends infer R1 extends ParserMonad
			? PeekToken<R1> extends { value: "not" }
				? SkipToken<R1> extends infer R2 extends ParserMonad
					? PeekToken<R2> extends { value: "exists" }
						? SkipToken<R2>
						: Tokens
					: never
				: Tokens
			: never
		: Tokens
