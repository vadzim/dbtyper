import type { JsqlDatabaseShape } from "../core/jsql-shapes.ts"
import type { JsqlDbGetSchema, JsqlDbReplaceSchema } from "../core/jsql-utils.ts"
import type { ErrorAtName, PeekToken, SkipToken } from "../lexer/parser-monad.ts"
import type { TokenEot } from "../lexer/sql-lexer.ts"
import type { TokenIdent } from "../lexer/sql-lexer.ts"
import type { TokenKey } from "../lexer/sql-lexer.ts"
import type { ParserMonad } from "../lexer/parser-monad.ts"
import type { FormatError, Errors } from "../dbtyper-error.ts"
import type { SkipFailedExpression, SkipFailedStatement } from "./skip-statement.ts"
import type { BuiltinSchemaName, BuiltinSchemaReadOnly } from "./builtin-schema.ts"

export type ParseDropSchema<Tokens extends ParserMonad, Db extends JsqlDatabaseShape> =
	PeekToken<Tokens> extends TokenKey<"if">
		? SkipToken<Tokens> extends infer A0 extends ParserMonad
			? PeekToken<A0> extends TokenKey<"exists">
				? ParseDropSchemaName<SkipToken<A0>, Db, true>
				: SkipFailedStatement<A0, Db, FormatError<Errors["EXPECTED_EXISTS_AFTER_IF_IN_DROP_SCHEMA"], []>>
			: never
		: ParseDropSchemaName<Tokens, Db, false>

type ParseDropSchemaAfterIdent<
	AfterName extends ParserMonad,
	Db extends JsqlDatabaseShape,
	IfExists extends boolean,
	SchemaName extends string,
	NameAt extends string,
> =
	PeekToken<AfterName> extends TokenKey<";"> | TokenEot
		? IfExists extends true
			? JsqlDbGetSchema<Db, SchemaName> extends null
				? [SkipToken<AfterName>, Db, null]
				: SchemaName extends keyof Db["schemas"]
					? JsqlDbReplaceSchema<Db, SchemaName, null> extends infer NewDb extends JsqlDatabaseShape
						? [SkipToken<AfterName>, NewDb, null]
						: never
					: never
			: JsqlDbGetSchema<Db, SchemaName> extends null
				? SkipFailedExpression<
						SkipToken<AfterName>,
						ErrorAtName<FormatError<Errors["SCHEMA_DOES_NOT_EXIST_USE_IF_EXISTS"], []>, NameAt>
					> extends [infer Rest extends ParserMonad, infer Err]
					? [Rest, Db, Err]
					: never
				: SchemaName extends keyof Db["schemas"]
					? JsqlDbReplaceSchema<Db, SchemaName, null> extends infer NewDb extends JsqlDatabaseShape
						? [SkipToken<AfterName>, NewDb, null]
						: never
					: never
		: SkipFailedStatement<AfterName, Db, FormatError<Errors["EXPECTED_SEMICOLON"], ["DROP SCHEMA"]>>

type ParseDropSchemaName<Tokens extends ParserMonad, Db extends JsqlDatabaseShape, IfExists extends boolean> =
	PeekToken<Tokens> extends infer NameTok
		? SkipToken<Tokens> extends infer AfterName extends ParserMonad
			? NameTok extends TokenIdent<infer SchemaName extends string>
				? ParseDropSchemaAfterBehaviour<AfterName, Db, IfExists, SchemaName, PeekToken<Tokens, "after">>
				: SkipFailedStatement<AfterName, Db, FormatError<Errors["EXPECTED_SCHEMA_NAME_IN_DROP_SCHEMA"], []>>
			: never
		: never

/**
 * SCHEMA-29: `CASCADE | RESTRICT` change nothing the types see (the schema goes with its objects). PGT-68: a built-in
 * schema cannot be dropped (3649).
 */
type ParseDropSchemaAfterBehaviour<
	AfterName extends ParserMonad,
	Db extends JsqlDatabaseShape,
	IfExists extends boolean,
	SchemaName extends string,
	NameAt extends string,
> =
	SchemaName extends BuiltinSchemaName<Db>
		? SkipFailedStatement<AfterName, Db, BuiltinSchemaReadOnly<SchemaName>>
		: PeekToken<AfterName> extends TokenIdent<"cascade" | "restrict">
			? ParseDropSchemaAfterIdent<SkipToken<AfterName>, Db, IfExists, SchemaName, NameAt>
			: ParseDropSchemaAfterIdent<AfterName, Db, IfExists, SchemaName, NameAt>
