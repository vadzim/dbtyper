/**
 * The parameter list of `CREATE FUNCTION` and the argument-type list of `DROP` / `ALTER FUNCTION` (FN-48, FN-52):
 * `[IN | OUT | INOUT | VARIADIC] [name] <type> [DEFAULT <expr> | = <expr>]`, comma-separated, after `(` up to and
 * including `)`. Each type is read in the schema at that point of the chain, as a column type, and classified:
 * typed, not typed by dbtyper (FN-51), or unknown (3625).
 */
import type { DialectFact } from "../core/dialect.ts"
import type { JsqlDatabaseShape, JsqlDataShape } from "../core/jsql-shapes.ts"
import type { JsqlDbFindUserType, JsqlDbGetData } from "../core/jsql-utils.ts"
import type { NonNull, SqlTypeShape } from "../core/sql-type-shape.ts"
import type { DbtyperErrorShape, Errors, FormatError } from "../dbtyper-error.ts"
import type { ParserMonad, PeekToken, SkipToken } from "../lexer/parser-monad.ts"
import type { TokenKey } from "../lexer/sql-lexer.ts"
import type { ParseSqlTypeAfterFirstWord } from "./parse-sql-type-words.ts"
import type { SkipBracketedUntil } from "./skip-statement.ts"

/** The lower-case word of a keyword or identifier token (punctuation keys too: `(`, `,`), else `""`. */
export type WordOf<Tok> = Tok extends { kind: "key" | "ident"; value: infer V extends string } ? Lowercase<V> : ""

/** A keyword or identifier token whose text is `V` (a name). */
export type WordToken<V extends string> = { kind: "key" | "ident"; value: V }

type ParamMode = "in" | "out" | "inout" | "variadic"

/** One parameter: its type is a shape, `{ untyped: name }` (FN-51) or the 3625 error. */
export type FunctionParam = {
	mode: ParamMode
	name: string | null
	type: SqlTypeShape | { untyped: string } | DbtyperErrorShape
	text: string
	dflt: boolean
}

/** FN-51: the types dbtyper does not type (polymorphic and pseudo-types; data, read by {@link ClassifyType}). */
type UntypedTypeNames =
	| "anyelement"
	| "anyarray"
	| "anynonarray"
	| "anyenum"
	| "anyrange"
	| "anymultirange"
	| "anycompatible"
	| "anycompatiblearray"
	| "anycompatiblenonarray"
	| "anycompatiblerange"
	| "anycompatiblemultirange"
	| "record"
	| "internal"
	| "cstring"
	| "any"

/** The written form of a type shape (messages and overload keys, FN-52): `text`, `integer[]`, an enum's name. */
export type TypeText<S> = S extends { type: "array"; arg: infer E }
	? `${TypeText<E>}[]`
	: S extends { type: "enum"; arg: readonly [infer N extends string, ...unknown[]] }
		? N
		: S extends { type: infer T extends string }
			? T
			: "unknown"

/** The type names the dialect knows for declarations (`functionTypeNames`, FN-37). */
export type IsKnownShape<Db, S extends SqlTypeShape> =
	DialectFact<Db, "functionTypeNames"> extends infer Names
		? [Names] extends ["any"]
			? true
			: S["type"] extends "enum"
				? true
				: S extends { type: "array"; arg: infer E extends SqlTypeShape }
					? IsKnownShape<Db, E>
					: S["type"] extends Names
						? true
						: false
		: never

type BaseName<S> = S extends { type: "array"; arg: infer E } ? BaseName<E> : S extends { type: infer T } ? T : never

/**
 * FN-48, FN-51: a type read for a signature: the shape (NOT NULL), `{ untyped }` for a polymorphic or pseudo-type, a
 * table row type or a composite type, else 3625 when the dialect does not know it.
 */
export type ClassifyType<Db extends JsqlDatabaseShape, S extends SqlTypeShape, Fn extends string> =
	BaseName<S> extends infer B extends string
		? B extends UntypedTypeNames
			? { untyped: B }
			: JsqlDbGetData<Db, Db["defaultSchema"], B> extends JsqlDataShape
				? { untyped: B } // a table row type (FN-51)
				: IsComposite<JsqlDbFindUserType<Db, Db["defaultSchema"], B>> extends true
					? { untyped: B }
					: IsKnownShape<Db, S> extends true
						? NonNull<S>
						: FormatError<Errors["UNKNOWN_TYPE_IN_FUNCTION_DECLARATION"], [TypeText<S>, Fn]>
		: never

type IsComposite<Found> = [Found] extends [never] ? false : Found extends { type: { kind: "composite" } } ? true : false

/** At the token after `(`: `[rest after ")", params | error]`. */
export type ParseFunctionParams<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Fn extends string,
	Acc extends readonly FunctionParam[] = [],
> =
	WordOf<PeekToken<Tokens>> extends ")"
		? [SkipToken<Tokens>, Acc]
		: ParseParam<Tokens, Db, Fn> extends [infer R extends ParserMonad, infer P]
			? P extends FunctionParam
				? WordOf<PeekToken<R>> extends ","
					? ParseFunctionParams<SkipToken<R>, Db, Fn, [...Acc, P]>
					: WordOf<PeekToken<R>> extends ")"
						? [SkipToken<R>, [...Acc, P]]
						: [R, FormatError<Errors["EXPECTED_COMMA_OR_CLOSE_PAREN_IN_ARGUMENT_LIST"], []>]
				: [R, P]
			: never

type ParamEnd = "," | ")" | "default" | "="

/** One parameter: mode, then `name type` or `type` (a type alone is followed by `,`, `)` or a default). */
type ParseParam<Tokens extends ParserMonad, Db extends JsqlDatabaseShape, Fn extends string> =
	WordOf<PeekToken<Tokens>> extends infer M extends ParamMode
		? ParseParamAfterMode<SkipToken<Tokens>, Db, Fn, M>
		: ParseParamAfterMode<Tokens, Db, Fn, "in">

/**
 * `name type` or `type`: after the first word, another word that does not go on a type name of several words
 * (`typeNameWords`: `double precision`) and is no default starts the type, so the first word was the name.
 */
type ParseParamAfterMode<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Fn extends string,
	M extends ParamMode,
> =
	PeekToken<Tokens> extends WordToken<infer W1 extends string>
		? SkipToken<Tokens> extends infer R1 extends ParserMonad
			? PeekToken<R1> extends WordToken<infer W2 extends string>
				? Lowercase<W2> extends
						ParamEnd | "[" | "(" | "." | ContinuationOf<DialectFact<Db, "typeNameWords">, Lowercase<W1>>
					? ParamAfterType<R1, Db, Fn, M, null, W1>
					: SkipToken<R1> extends infer R2 extends ParserMonad
						? ParamAfterType<R2, Db, Fn, M, W1, W2>
						: never
				: ParamAfterType<R1, Db, Fn, M, null, W1>
			: never
		: [Tokens, FormatError<Errors["EXPECTED_TYPE_NAME"], [""]>]

type ContinuationOf<Words, Prefix extends string> = Prefix extends keyof Words ? Words[Prefix] : never

/**
 * A signature type after its first word `W1` (`Tokens` is after it): `[rest, shape | { untyped } | error]`. A
 * schema-qualified name (`app.t`) is not read yet: `{ untyped }` (FN-48, FN-Q10).
 */
export type ReadSignatureType<Tokens extends ParserMonad, Db extends JsqlDatabaseShape, W1 extends string> =
	WordOf<PeekToken<Tokens>> extends "."
		? SkipToken<Tokens> extends infer R2 extends ParserMonad
			? PeekToken<R2> extends WordToken<infer T extends string>
				? [SkipToken<R2>, { untyped: `${W1}.${T}` }]
				: [R2, FormatError<Errors["EXPECTED_NAME_AFTER_DOT_IN_QUALIFIED_NAME"], []>]
			: never
		: ParseSqlTypeAfterFirstWord<Tokens, Db, W1>

/** A type read by {@link ReadSignatureType}, classified (FN-48, FN-51). */
type Classified<Db extends JsqlDatabaseShape, X, Fn extends string> = X extends SqlTypeShape
	? ClassifyType<Db, X, Fn>
	: X

type TextOf<X> = X extends { untyped: infer U extends string } ? U : TypeText<X>

/** The type whose first word is `W` (`Tokens` is after it), then the optional default. */
type ParamAfterType<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Fn extends string,
	M extends ParamMode,
	Name extends string | null,
	W extends string,
> =
	ReadSignatureType<Tokens, Db, W> extends [infer R extends ParserMonad, infer X]
		? X extends SqlTypeShape | { untyped: string }
			? ParamDefault<R, Db, Fn, M, Name, X>
			: [R, X]
		: never

/** An optional `DEFAULT <expr>` / `= <expr>` (not checked, FN-48) after the type `X`. */
type ParamDefault<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Fn extends string,
	M extends ParamMode,
	Name extends string | null,
	X,
> =
	WordOf<PeekToken<Tokens>> extends "default" | "="
		? SkipBracketedUntil<SkipToken<Tokens>, TokenKey<"," | ")">> extends [infer R extends ParserMonad, unknown]
			? [R, { mode: M; name: Name; type: Classified<Db, X, Fn>; text: TextOf<X>; dflt: true }]
			: never
		: [Tokens, { mode: M; name: Name; type: Classified<Db, X, Fn>; text: TextOf<X>; dflt: false }]

/** FN-52: the identity of a signature: its IN, INOUT and VARIADIC types, `text, integer`. */
export type ParamsKey<Ps extends readonly FunctionParam[], Acc extends string = ""> = Ps extends readonly [
	infer H extends FunctionParam,
	...infer T extends readonly FunctionParam[],
]
	? H["mode"] extends "out"
		? ParamsKey<T, Acc>
		: ParamsKey<T, Acc extends "" ? H["text"] : `${Acc}, ${H["text"]}`>
	: Acc

/** The first error among the parameter types. */
export type ParamsError<Ps extends readonly FunctionParam[]> = Ps extends readonly [
	infer H extends FunctionParam,
	...infer T extends readonly FunctionParam[],
]
	? H["type"] extends DbtyperErrorShape
		? H["type"]
		: ParamsError<T>
	: null
