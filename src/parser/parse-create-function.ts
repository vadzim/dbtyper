/**
 * `CREATE [OR REPLACE] FUNCTION name(<parameters>) [RETURNS …] <options and body>` on a chain whose dialect declares
 * functions this way (`createFunction` fact; PostgreSQL, FN-47…FN-53): the signature becomes overloads of the chain's
 * declared functions in the internal catalog shape (src/core/sql-functions.ts), which the map fills too. The body is
 * one string (`$$…$$`, `'…'`, `'obj', 'symbol'`) or a `BEGIN ATOMIC … END` block and is never read.
 */
import type { JsqlDatabaseShape } from "../core/jsql-shapes.ts"
import type { JsqlDbGetData } from "../core/jsql-utils.ts"
import type { FunctionSignature } from "../core/sql-functions.ts"
import type { Nullable, SqlTypeShape } from "../core/sql-type-shape.ts"
import type { DbtyperErrorShape, Errors, FormatError } from "../dbtyper-error.ts"
import type { ParserMonad, PeekToken, SkipToken } from "../lexer/parser-monad.ts"
import type { TokenEot, TokenKey } from "../lexer/sql-lexer.ts"
import type { DeclareFunction } from "./function-declarations.ts"
import type {
	ClassifyType,
	WordToken,
	FunctionParam,
	ParamsError,
	ParamsKey,
	ParseFunctionParams,
	ReadSignatureType,
	WordOf,
} from "./parse-function-params.ts"
import type { SkipFailedStatement } from "./skip-statement.ts"
import type { BuiltinSchemaName, BuiltinSchemaReadOnly } from "./builtin-schema.ts"

/** At the token after `FUNCTION`. Returns `[rest, db, error | null]`. */
export type ParseCreateFunction<Tokens extends ParserMonad, Db extends JsqlDatabaseShape, Replace extends boolean> =
	ParseQualifiedNameBeforeParen<Tokens, Db> extends [infer R extends ParserMonad, infer E, infer Sch, infer Name]
		? E extends DbtyperErrorShape
			? SkipFailedStatement<R, Db, E>
			: Name extends string
				? WordOf<PeekToken<R>> extends "("
					? ParseFunctionParams<SkipToken<R>, Db, Name> extends [infer R2 extends ParserMonad, infer Ps]
						? Ps extends readonly FunctionParam[]
							? ParamsError<Ps> extends infer PE extends DbtyperErrorShape
								? SkipFailedStatement<R2, Db, PE>
								: ParseResult<R2, Db, Name, Ps> extends [infer R3 extends ParserMonad, infer Res]
									? Res extends DbtyperErrorShape
										? SkipFailedStatement<R3, Db, Res>
										: ParseOptions<R3, { strict: false; window: false }> extends [
													infer R4 extends ParserMonad,
													infer O extends Opts,
											  ]
											? Declare<
													R4,
													Db,
													Sch extends Db["defaultSchema"] ? true : false,
													Name,
													Ps,
													Res,
													O,
													Replace
												>
											: never
									: never
							: SkipFailedStatement<R2, Db, Ps & DbtyperErrorShape>
						: never
					: SkipFailedStatement<R, Db, FormatError<Errors["UNEXPECTED_TOKEN"], ["CREATE FUNCTION"]>>
				: never
		: never

/** `[schema.]name` followed by `(`: `[rest, null, schema, name]` or `[rest, error, never, never]`. */
type ParseQualifiedNameBeforeParen<Tokens extends ParserMonad, Db extends JsqlDatabaseShape> =
	PeekToken<Tokens> extends WordToken<infer A extends string>
		? SkipToken<Tokens> extends infer R1 extends ParserMonad
			? WordOf<PeekToken<R1>> extends "."
				? SkipToken<R1> extends infer R2 extends ParserMonad
					? PeekToken<R2> extends WordToken<infer B extends string>
						? A extends BuiltinSchemaName<Db>
							? [SkipToken<R2>, BuiltinSchemaReadOnly<A>, never, never] // PGT-68
							: [SkipToken<R2>, null, A, B]
						: [R2, FormatError<Errors["EXPECTED_NAME_AFTER_DOT_IN_QUALIFIED_NAME"], []>, never, never]
					: never
				: [R1, null, Db["defaultSchema"], A]
			: never
		: [Tokens, FormatError<Errors["EXPECTED_NAME"], []>, never, never]

/**
 * FN-49, FN-50: the result: `{ returns }` for the signature, `"trigger"` (declares nothing callable, FN-51), or an
 * error. OUT / INOUT parameters, when there are any, give it (FN-50).
 */
type ParseResult<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Fn extends string,
	Ps extends readonly FunctionParam[],
> =
	WordOf<PeekToken<Tokens>> extends "returns"
		? SkipToken<Tokens> extends infer R1 extends ParserMonad
			? WordOf<PeekToken<R1>> extends "setof"
				? ReturnsType<SkipToken<R1>, Db, Fn, Ps, true>
				: WordOf<PeekToken<R1>> extends "table"
					? ReturnsTable<SkipToken<R1>, Db, Fn>
					: ReturnsType<R1, Db, Fn, Ps, false>
			: never
		: OutResult<Ps, false> extends infer O
			? [O] extends [never]
				? [Tokens, FormatError<Errors["UNEXPECTED_TOKEN"], ["CREATE FUNCTION"]>]
				: [Tokens, O]
			: never

/** `RETURNS TABLE (c <type>, …)`, at the token after TABLE. */
type ReturnsTable<Tokens extends ParserMonad, Db extends JsqlDatabaseShape, Fn extends string> =
	WordOf<PeekToken<Tokens>> extends "("
		? ParseFunctionParams<SkipToken<Tokens>, Db, Fn> extends [infer R2 extends ParserMonad, infer Cols]
			? Cols extends readonly FunctionParam[]
				? ParamsError<Cols> extends infer CE extends DbtyperErrorShape
					? [R2, CE]
					: [R2, TableResult<Cols, true>]
				: [R2, Cols]
			: never
		: [Tokens, FormatError<Errors["UNEXPECTED_TOKEN"], ["RETURNS TABLE"]>]

type Outputs<Ps extends readonly FunctionParam[]> = Ps extends readonly [
	infer H extends FunctionParam,
	...infer T extends readonly FunctionParam[],
]
	? H["mode"] extends "out" | "inout"
		? [H, ...Outputs<T>]
		: Outputs<T>
	: []

/** FN-50: the result the OUT parameters give, `never` without any. */
type OutResult<Ps extends readonly FunctionParam[], SetOf extends boolean> =
	Outputs<Ps> extends infer Outs extends readonly FunctionParam[]
		? Outs extends readonly []
			? never
			: Outs extends readonly [infer One extends FunctionParam]
				? Typed<One["type"], SetOf>
				: TableResult<Outs, false>
		: never

/** A type not typed (FN-51) with SETOF stays a FROM item (`select * from f()` is 3627, not an unknown table). */
type Typed<T, SetOf extends boolean> = T extends { untyped: string }
	? { untyped: T["untyped"]; returns: SetOf extends true ? { table: {} } : SqlTypeShape }
	: SetOf extends true
		? { returns: { setof: T } }
		: { returns: T }

/** FN-49, FN-50: `{ table }` of the columns, every one nullable; an unnamed column is `columnN` by position. */
type TableResult<Cols extends readonly FunctionParam[], _Named extends boolean> = {
	returns: { table: TableColumns<Cols> }
}

type TableColumns<Cols extends readonly FunctionParam[], Acc = {}, I extends unknown[] = [0]> = Cols extends readonly [
	infer H extends FunctionParam,
	...infer T extends readonly FunctionParam[],
]
	? TableColumns<
			T,
			Acc & Record<H["name"] extends string ? H["name"] : `column${I["length"]}`, ColumnShape<H["type"]>>,
			[...I, 0]
		>
	: { [K in keyof Acc]: Acc[K] }

type ColumnShape<T> = T extends SqlTypeShape ? Nullable<T> : { type: "unknown"; arg: null; nullable: true }

/** `RETURNS [SETOF] <type>`: a type, `void`, a trigger, `record` (the OUT parameters), or a table or view's row. */
type ReturnsType<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Fn extends string,
	Ps extends readonly FunctionParam[],
	SetOf extends boolean,
> =
	PeekToken<Tokens> extends WordToken<infer W1 extends string>
		? SkipToken<Tokens> extends infer R1 extends ParserMonad
			? ReadSignatureType<R1, Db, W1> extends [infer R extends ParserMonad, infer S]
				? [OutResult<Ps, SetOf>] extends [never]
					? S extends SqlTypeShape
						? [R, ReturnShape<Db, Fn, S, SetOf>]
						: S extends { untyped: string } // FN-49, FN-Q10: `app.t`
							? [R, Typed<S, SetOf>]
							: [R, S]
					: [R, OutResult<Ps, SetOf>]
				: never
			: never
		: [Tokens, FormatError<Errors["EXPECTED_TYPE_NAME"], [""]>]

type ReturnShape<
	Db extends JsqlDatabaseShape,
	Fn extends string,
	S extends SqlTypeShape,
	SetOf extends boolean,
> = S["type"] extends "trigger" | "event_trigger"
	? "trigger"
	: S["type"] extends "void"
		? { returns: { type: "void"; arg: null; nullable: false } }
		: JsqlDbGetData<Db, Db["defaultSchema"], S["type"]> extends { columns: infer C }
			? { returns: { table: { -readonly [K in keyof C]: C[K] } } }
			: ClassifyType<Db, S, Fn> extends infer T
				? T extends DbtyperErrorShape
					? T
					: Typed<T, SetOf>
				: never

type Opts = { strict: boolean; window: boolean }

/** The options and the body, to the end of the statement: only STRICT / null-input and WINDOW matter (FN-49). */
type ParseOptions<Tokens extends ParserMonad, O extends Opts> =
	PeekToken<Tokens> extends TokenKey<";"> | TokenEot
		? [Tokens, O]
		: WordOf<PeekToken<Tokens>> extends infer W
			? [W] extends ["strict"]
				? ParseOptions<SkipToken<Tokens>, { strict: true; window: O["window"] }>
				: [W] extends ["returns"] // RETURNS NULL ON NULL INPUT
					? ParseOptions<SkipToken<Tokens>, { strict: true; window: O["window"] }>
					: [W] extends ["called"] // CALLED ON NULL INPUT
						? ParseOptions<SkipToken<Tokens>, { strict: false; window: O["window"] }>
						: [W] extends ["window"]
							? ParseOptions<SkipToken<Tokens>, { strict: O["strict"]; window: true }>
							: [W] extends ["begin"]
								? SkipAtomicBody<SkipToken<Tokens>, O, []>
								: ParseOptions<SkipToken<Tokens>, O>
			: never

/** `BEGIN ATOMIC … END`: its `;` do not end the statement; `CASE … END` and inner `BEGIN … END` nest. */
type SkipAtomicBody<Tokens extends ParserMonad, O extends Opts, Depth extends unknown[]> =
	PeekToken<Tokens> extends TokenEot
		? [Tokens, O]
		: WordOf<PeekToken<Tokens>> extends "case" | "begin"
			? SkipAtomicBody<SkipToken<Tokens>, O, [...Depth, 0]>
			: WordOf<PeekToken<Tokens>> extends "end"
				? Depth extends [unknown, ...infer T]
					? SkipAtomicBody<SkipToken<Tokens>, O, T>
					: ParseOptions<SkipToken<Tokens>, O>
				: SkipAtomicBody<SkipToken<Tokens>, O, Depth>

/** The IN, INOUT and VARIADIC parameters. */
type Inputs<Ps extends readonly FunctionParam[]> = Ps extends readonly [
	infer H extends FunctionParam,
	...infer T extends readonly FunctionParam[],
]
	? H["mode"] extends "out"
		? Inputs<T>
		: [H, ...Inputs<T>]
	: []

type FirstUntyped<Ps extends readonly FunctionParam[]> = Ps extends readonly [
	infer H extends FunctionParam,
	...infer T extends readonly FunctionParam[],
]
	? H["type"] extends { untyped: infer U extends string }
		? U
		: FirstUntyped<T>
	: never

type ArgTypes<Ps> = {
	[I in keyof Ps]: Ps[I] extends { type: SqlTypeShape }
		? Ps[I]["type"]
		: { type: "unknown"; arg: null; nullable: false }
}

type VariadicOf<Ps extends readonly FunctionParam[]> = Ps extends readonly [...infer _, infer L extends FunctionParam]
	? L["mode"] extends "variadic"
		? L["type"] extends { type: "array"; arg: infer E }
			? E
			: { type: "unknown"; arg: null; nullable: false }
		: null
	: null

type NonVariadic<Ps extends readonly FunctionParam[]> = Ps extends readonly [
	...infer I extends readonly FunctionParam[],
	infer L extends FunctionParam,
]
	? L["mode"] extends "variadic"
		? I
		: Ps
	: Ps

/** FN-48: a parameter with a default may be left out from the right: one overload per argument count. */
type DefaultCounts<
	Ps extends readonly FunctionParam[],
	Acc extends readonly (readonly FunctionParam[])[] = [Ps],
> = Ps extends readonly [...infer I extends readonly FunctionParam[], infer L extends FunctionParam]
	? L["dflt"] extends true
		? DefaultCounts<I, [I, ...Acc]>
		: Acc
	: Acc

type Signatures<
	Name extends string,
	Key extends string,
	Ins extends readonly FunctionParam[],
	Res,
	O extends Opts,
> = SignatureList<Name, Key, DefaultCounts<NonVariadic<Ins>>, VariadicOf<Ins>, Res, O, FirstUntyped<Ins>>

/** Homomorphic over the argument lists `Lists` (a type parameter), so the tuple stays a tuple. */
type SignatureList<Name extends string, Key extends string, Lists, V, Res, O extends Opts, U> = {
	[I in keyof Lists]: Lists[I] extends readonly FunctionParam[] ? Signature<Name, Key, Lists[I], V, Res, O, U> : never
}

type Signature<
	Name extends string,
	Key extends string,
	Args extends readonly FunctionParam[],
	V,
	Res,
	O extends Opts,
	U,
> = {
	name: Name
	args: ArgTypes<Args>
	variadic: V
	returns: Res extends { returns: infer R } ? R : never
	nullable: Res extends { returns: { type: "void" } } ? "never" : O["strict"] extends true ? "args" : "always"
	kind: O["window"] extends true ? "window" : "scalar"
	key: Key
} & ([U] extends [never] ? (Res extends { untyped: infer RU extends string } ? { untyped: RU } : {}) : { untyped: U })

/** FN-47: declare it when the schema is the default one; a trigger function is kept, hidden (FN-51). */
type Declare<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Home extends boolean,
	Name extends string,
	Ps extends readonly FunctionParam[],
	Res,
	O extends Opts,
	Replace extends boolean,
> = Home extends true
	? ParamsKey<Ps> extends infer Key extends string
		? (
				Res extends "trigger" ? [TriggerSignature<Name, Key>] : Signatures<Name, Key, Inputs<Ps>, Res, O>
			) extends infer New extends readonly FunctionSignature[]
			? DeclareFunction<Db, Lowercase<Name>, Key, New, Replace, Name> extends [
					infer NewDb extends JsqlDatabaseShape,
					infer E,
				]
				? [SkipToken<Tokens>, NewDb, E]
				: never
			: never
		: never
	: [SkipToken<Tokens>, Db, null]

type TriggerSignature<Name extends string, Key extends string> = {
	name: Name
	args: []
	variadic: null
	returns: SqlTypeShape
	nullable: "always"
	kind: "scalar"
	key: Key
	hidden: true
}
