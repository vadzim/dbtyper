import type { JsqlDatabaseShape, JsqlSchemaShape, JsqlTypeShape } from "../core/jsql-shapes.ts"
import type { ErrorAtName, ErrorUpTo, PeekToken, SkipToken } from "../lexer/parser-monad.ts"
import type { TokenEot } from "../lexer/sql-lexer.ts"
import type { TokenString } from "../lexer/sql-lexer.ts"
import type { TokenKey, TokenIdent, AsIdent } from "../lexer/sql-lexer.ts"
import type { ParserMonad } from "../lexer/parser-monad.ts"
import type { DbtyperError, DbtyperErrorShape, FormatError, Errors, TokenPlace } from "../dbtyper-error.ts"
import type { ParseSqlType } from "./parse-sql-type-words.ts"
import type { SkipBracketedUntil, SkipFailedExpression, SkipFailedStatement } from "./skip-statement.ts"
import type { ParseQualifiedName } from "./parse-qualified-name.ts"
import type { JsqlDbGetSchema, JsqlDbGetType, JsqlDbReplaceEnum, JsqlDbReplaceType } from "../core/jsql-utils.ts"

export type ParseCreateType<Tokens extends ParserMonad, Db extends JsqlDatabaseShape> =
	PeekToken<Tokens> extends TokenKey<"if">
		? SkipToken<Tokens> extends infer A0 extends ParserMonad
			? PeekToken<A0> extends TokenKey<"not">
				? SkipToken<A0> extends infer A1 extends ParserMonad
					? PeekToken<A1> extends TokenKey<"exists">
						? ParseCreateTypeQualified<SkipToken<A1>, Db, true>
						: SkipFailedExpression<
									A1,
									FormatError<Errors["EXPECTED_EXISTS_AFTER_IF_NOT_IN_CREATE_TYPE"], []>
							  > extends [infer Rest extends ParserMonad, infer Err]
							? [Rest, Db, Err]
							: never
					: never
				: SkipFailedStatement<A0, Db, FormatError<Errors["EXPECTED_NOT_AFTER_IF_IN_CREATE_TYPE"], []>>
			: never
		: ParseCreateTypeQualified<Tokens, Db, false>

type ParseCreateTypeQualifiedWhenSchKnown<
	R extends ParserMonad,
	Db extends JsqlDatabaseShape,
	IfNotExists extends boolean,
	Sch extends keyof Db["schemas"] & string,
	Typ extends string,
	NameAt extends string,
> =
	JsqlDbGetType<Db, Sch, Typ> extends null
		? ParseCreateTypeAsEnum<R, Db, Sch, Typ, IfNotExists>
		: IfNotExists extends true
			? ParseCreateTypeAsEnum<R, Db, Sch, Typ, true>
			: SkipFailedStatement<
					R,
					Db,
					ErrorUpTo<
						FormatError<Errors["TYPE_ALREADY_EXISTS_USE_IF_NOT_EXISTS"], []>,
						TokenPlace<NameAt, "token">,
						PeekToken<R, "place">
					>
				>

/** `NameAt`: the text after the name's first token, where an unknown schema points (#384). */
type ParseCreateTypeQualifiedWhenNameOk<
	R extends ParserMonad,
	Db extends JsqlDatabaseShape,
	IfNotExists extends boolean,
	Sch extends string,
	Typ extends string,
	NameAt extends string,
> =
	JsqlDbGetSchema<Db, Sch> extends JsqlSchemaShape
		? Sch extends keyof Db["schemas"]
			? ParseCreateTypeQualifiedWhenSchKnown<R, Db, IfNotExists, Sch & keyof Db["schemas"] & string, Typ, NameAt>
			: never
		: SkipFailedStatement<R, Db, ErrorAtName<FormatError<Errors["UNKNOWN_SCHEMA"], [Sch, "CREATE TYPE"]>, NameAt>>

type ParseCreateTypeQualified<Tokens extends ParserMonad, Db extends JsqlDatabaseShape, IfNotExists extends boolean> =
	ParseQualifiedName<Tokens, Db> extends [
		infer R extends ParserMonad,
		infer E,
		infer Sch extends string,
		infer Typ extends string,
	]
		? E extends null
			? ParseCreateTypeQualifiedWhenNameOk<R, Db, IfNotExists, Sch, Typ, PeekToken<Tokens, "after">>
			: [R, Db, E extends DbtyperErrorShape ? E : FormatError<Errors["INVALID_CREATE_TYPE_NAME_PARSE"], []>]
		: never

type ParseCreateTypeAsEnum<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Schema extends string,
	TypeName extends string,
	IfNotExists extends boolean,
> =
	PeekToken<Tokens> extends infer AsTok
		? SkipToken<Tokens> extends infer AfterAs extends ParserMonad
			? AsTok extends TokenKey<"as">
				? PeekToken<AfterAs> extends infer EnumTok
					? SkipToken<AfterAs> extends infer AfterEnum extends ParserMonad
						? EnumTok extends TokenKey<"enum">
							? IfNotExists extends true
								? JsqlDbGetType<Db, Schema, TypeName> extends null
									? ParseCreateTypeEnumBody<AfterEnum, Db, Schema, TypeName, []>
									: ParseCreateTypeSkipEnumBody<AfterEnum, Db>
								: ParseCreateTypeEnumBody<AfterEnum, Db, Schema, TypeName, []>
							: [EnumTok, AsIdent<PeekToken<AfterEnum>>] extends [
										TokenKey<"(">,
										TokenIdent<string> | TokenKey<")">,
								  ]
								? ParseCreateCompositeType<AfterEnum, Db, Schema, TypeName, IfNotExists>
								: SkipFailedExpression<
											AfterEnum,
											FormatError<Errors["EXPECTED_ENUM_AFTER_AS_IN_CREATE_TYPE"], []>
									  > extends [infer Rest extends ParserMonad, infer Err]
									? [Rest, Db, Err]
									: never
						: never
					: never
				: SkipFailedExpression<
							AfterAs,
							FormatError<Errors["EXPECTED_AS_AFTER_TYPE_NAME_IN_CREATE_TYPE"], []>
					  > extends [infer Rest extends ParserMonad, infer Err]
					? [Rest, Db, Err]
					: never
			: never
		: never

type ParseCreateTypeSkipEnumBody<Tokens extends ParserMonad, Db extends JsqlDatabaseShape> =
	PeekToken<Tokens> extends infer OpenTok
		? SkipToken<Tokens> extends infer AfterOpen extends ParserMonad
			? OpenTok extends TokenKey<"(">
				? SkipToCloseParenAndSemi<AfterOpen, Db>
				: SkipFailedExpression<
							AfterOpen,
							FormatError<Errors["EXPECTED_OPEN_PAREN_BEFORE_ENUM_VALUES_IN_CREATE_TYPE"], []>
					  > extends [infer Rest extends ParserMonad, infer Err]
					? [Rest, Db, Err]
					: never
			: never
		: never

type SkipToCloseParenAndSemi<Tokens extends ParserMonad, Db extends JsqlDatabaseShape> =
	PeekToken<Tokens> extends infer Tok
		? SkipToken<Tokens> extends infer R extends ParserMonad
			? Tok extends TokenKey<")">
				? PeekToken<R> extends infer Tok2
					? SkipToken<R> extends infer R2 extends ParserMonad
						? Tok2 extends TokenKey<";"> | TokenEot
							? [R2, Db, null]
							: SkipFailedStatement<R2, Db, FormatError<Errors["EXPECTED_SEMICOLON"], ["CREATE TYPE"]>>
						: never
					: never
				: Tok extends TokenEot
					? [R, Db, FormatError<Errors["UNEXPECTED_END_IN_CREATE_TYPE_ENUM_BODY"], []>]
					: SkipToCloseParenAndSemi<R, Db>
			: never
		: never

type ParseCreateTypeEnumBody<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Schema extends string,
	TypeName extends string,
	Stack extends readonly string[],
> =
	PeekToken<Tokens> extends infer OpenTok
		? SkipToken<Tokens> extends infer AfterOpen extends ParserMonad
			? OpenTok extends TokenKey<"(">
				? ParseEnumValues<AfterOpen, Db, Schema, TypeName, Stack>
				: SkipFailedExpression<
							AfterOpen,
							FormatError<Errors["EXPECTED_OPEN_PAREN_BEFORE_ENUM_VALUES_IN_CREATE_TYPE"], []>
					  > extends [infer Rest extends ParserMonad, infer Err]
					? [Rest, Db, Err]
					: never
			: never
		: never

type ParseEnumValues<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Schema extends string,
	TypeName extends string,
	Stack extends readonly string[],
> =
	PeekToken<Tokens> extends infer Tok
		? SkipToken<Tokens> extends infer R extends ParserMonad
			? Tok extends TokenString<infer Val extends string>
				? ParseAfterEnumValue<R, Db, Schema, TypeName, readonly [...Stack, Val]>
				: Tok extends TokenKey<")">
					? Stack extends readonly []
						? [R, Db, FormatError<Errors["EMPTY_ENUM_VALUES_LIST_IN_CREATE_TYPE"], []>]
						: JsqlDbReplaceEnum<Db, Schema, TypeName, Stack> extends infer NewDb extends JsqlDatabaseShape
							? ParseCreateTypeCloseSemi<R, NewDb>
							: never
					: SkipFailedExpression<
								R,
								FormatError<Errors["EXPECTED_STRING_LITERAL_FOR_ENUM_VALUE_IN_CREATE_TYPE"], []>
						  > extends [infer Rest extends ParserMonad, infer Err]
						? [Rest, Db, Err]
						: never
			: never
		: never

type ParseAfterEnumValue<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Schema extends string,
	TypeName extends string,
	Stack extends readonly string[],
> =
	PeekToken<Tokens> extends infer Tok
		? SkipToken<Tokens> extends infer R extends ParserMonad
			? Tok extends TokenKey<",">
				? ParseEnumValues<R, Db, Schema, TypeName, Stack>
				: Tok extends TokenKey<")">
					? JsqlDbReplaceEnum<Db, Schema, TypeName, Stack> extends infer NewDb extends JsqlDatabaseShape
						? ParseCreateTypeCloseSemi<R, NewDb>
						: never
					: SkipFailedExpression<
								R,
								FormatError<Errors["EXPECTED_COMMA_OR_CLOSE_PAREN_AFTER_ENUM_VALUE_IN_CREATE_TYPE"], []>
						  > extends [infer Rest extends ParserMonad, infer Err]
						? [Rest, Db, Err]
						: never
			: never
		: never

type ParseCreateTypeCloseSemi<Tokens extends ParserMonad, NewDb extends JsqlDatabaseShape> =
	PeekToken<Tokens> extends TokenKey<";"> | TokenEot
		? [SkipToken<Tokens>, NewDb, null]
		: SkipFailedStatement<Tokens, NewDb, FormatError<Errors["EXPECTED_SEMICOLON"], ["CREATE TYPE"]>>

/**
 * `CREATE TYPE t AS (a int, b text)`, after the `(` (PGT-15): a composite type has no TypeScript mapping, so a column of
 * it may be created and using it in a result is CORE-14. The attributes are not typed.
 */
type ParseCreateCompositeType<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Schema extends string,
	TypeName extends string,
	IfNotExists extends boolean,
> =
	CompositeExtensionError<Tokens, Db> extends [infer Rest extends ParserMonad, infer ExtErr]
		? ExtErr extends DbtyperErrorShape
			? SkipFailedStatement<Rest, Db, ExtErr>
			: SkipBracketedUntil<Rest, TokenKey<")">> extends [infer R extends ParserMonad, infer Res]
				? Res extends DbtyperErrorShape
					? SkipFailedStatement<R, Db, Res>
					: [IfNotExists, JsqlDbGetType<Db, Schema, TypeName>] extends [true, JsqlTypeShape]
						? ParseCreateTypeCloseSemi<SkipToken<R>, Db>
						: JsqlDbReplaceType<Db, Schema, TypeName, { kind: "composite" }> extends infer NewDb extends
									JsqlDatabaseShape
							? ParseCreateTypeCloseSemi<SkipToken<R>, NewDb>
							: never
				: never
		: never

/**
 * PGT-55: the attributes are not typed, but the type of an attribute that is a pgvector type needs `CREATE EXTENSION
 * vector` (`CREATE TYPE t AS (a vector(3))`). Reads `name type` attributes up to the first token that does not follow
 * one: `[rest, dbtyper:3660]`, or `[rest, null]` with `rest` where the reading stopped (the caller skips the rest of
 * the list from there).
 */
type CompositeExtensionError<Tokens extends ParserMonad, Db> =
	PeekToken<Tokens> extends TokenIdent<string>
		? ParseSqlType<SkipToken<Tokens>, Db> extends [infer R extends ParserMonad, infer Shape]
			? Shape extends DbtyperError<3660, string>
				? [R, Shape]
				: Shape extends DbtyperErrorShape
					? [R, null]
					: PeekToken<R> extends TokenKey<",">
						? CompositeExtensionError<SkipToken<R>, Db>
						: [R, null]
			: never
		: [Tokens, null]
