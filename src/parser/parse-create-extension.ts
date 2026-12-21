/**
 * `CREATE EXTENSION [IF NOT EXISTS] name [WITH] [SCHEMA s] [VERSION v] [CASCADE]` (PGT-21, PGT-55): skipped, but the
 * name of a typed extension (`vector`) is recorded in the state, so its types are known to the later statements.
 * DROP EXTENSION stays skipped.
 */
import type { JsqlDatabaseShape } from "../core/jsql-shapes.ts"
import type { DbWithExtension } from "../core/dialect-extensions.ts"
import type { ParserMonad, PeekToken, SkipToken } from "../lexer/parser-monad.ts"
import type { ParseSkipStatement } from "./skip-statement.ts"

/** At the token after `EXTENSION`: past `IF NOT EXISTS`, then the name. */
export type ParseCreateExtension<Tokens extends ParserMonad, Db extends JsqlDatabaseShape> =
	PeekToken<Tokens> extends { value: "if" }
		? SkipToken<Tokens> extends infer R1 extends ParserMonad
			? PeekToken<R1> extends { value: "not" }
				? SkipToken<R1> extends infer R2 extends ParserMonad
					? PeekToken<R2> extends { value: "exists" }
						? ExtensionName<SkipToken<R2>, Db>
						: ExtensionName<R2, Db>
					: never
				: ExtensionName<R1, Db>
			: never
		: ExtensionName<Tokens, Db>

/** At the extension's name: the rest of the statement is skipped. */
type ExtensionName<Tokens extends ParserMonad, Db extends JsqlDatabaseShape> =
	PeekToken<Tokens> extends { kind: "ident" | "key"; value: infer Name extends string }
		? ParseSkipStatement<Tokens, Db> extends [infer After extends ParserMonad, infer _, infer Res]
			? DbWithExtension<Db, Lowercase<Name>> extends infer NewDb extends JsqlDatabaseShape
				? [After, NewDb, Res]
				: never
			: never
		: ParseSkipStatement<Tokens, Db>
