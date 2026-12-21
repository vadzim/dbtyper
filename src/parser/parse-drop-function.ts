/**
 * `DROP FUNCTION [IF EXISTS] name[(<argument types>)][, …] [CASCADE | RESTRICT]` and `ALTER FUNCTION
 * name[(<argument types>)] RENAME TO new_name` (FN-52): they remove or rename a declared overload, keyed by its
 * argument types; every other `ALTER FUNCTION` form changes nothing. A name in another schema than the chain's default
 * one was never declared (FN-47) and is stepped over.
 */
import type { JsqlDatabaseShape } from "../core/jsql-shapes.ts"
import type { DbtyperErrorShape, Errors, FormatError } from "../dbtyper-error.ts"
import type { ParserMonad, PeekToken, SkipToken } from "../lexer/parser-monad.ts"
import type { DropFunction, RenameFunction } from "./function-declarations.ts"
import type { FunctionParam, WordToken, ParamsKey, ParseFunctionParams, WordOf } from "./parse-function-params.ts"
import type { ParseSkipStatement, SkipFailedStatement } from "./skip-statement.ts"
import type { BuiltinSchemaName, BuiltinSchemaReadOnly } from "./builtin-schema.ts"

/** `[schema.]name[(types)]`: `[rest, home, name, key | null]` or `[rest, error, never, never]`. */
type ParseSignatureRef<Tokens extends ParserMonad, Db extends JsqlDatabaseShape> =
	PeekToken<Tokens> extends WordToken<infer A extends string>
		? SkipToken<Tokens> extends infer R1 extends ParserMonad
			? WordOf<PeekToken<R1>> extends "."
				? SkipToken<R1> extends infer R2 extends ParserMonad
					? PeekToken<R2> extends WordToken<infer B extends string>
						? A extends BuiltinSchemaName<Db>
							? [SkipToken<R2>, BuiltinSchemaReadOnly<A>, never, never] // PGT-68
							: RefArgs<SkipToken<R2>, Db, A extends Db["defaultSchema"] ? true : false, B>
						: [R2, FormatError<Errors["EXPECTED_NAME_AFTER_DOT_IN_QUALIFIED_NAME"], []>, never, never]
					: never
				: RefArgs<R1, Db, true, A>
			: never
		: [Tokens, FormatError<Errors["EXPECTED_NAME"], []>, never, never]

type RefArgs<Tokens extends ParserMonad, Db extends JsqlDatabaseShape, Home extends boolean, Name extends string> =
	WordOf<PeekToken<Tokens>> extends "("
		? ParseFunctionParams<SkipToken<Tokens>, Db, Name> extends [infer R extends ParserMonad, infer Ps]
			? Ps extends readonly FunctionParam[]
				? [R, Home, Name, ParamsKey<Ps>]
				: [R, Ps, never, never]
			: never
		: [Tokens, Home, Name, null]

/** At the token after `FUNCTION` of DROP. */
export type ParseDropFunction<Tokens extends ParserMonad, Db extends JsqlDatabaseShape> =
	WordOf<PeekToken<Tokens>> extends "if"
		? SkipToken<Tokens> extends infer R1 extends ParserMonad
			? WordOf<PeekToken<R1>> extends "exists"
				? DropItems<SkipToken<R1>, Db, true>
				: ParseSkipStatement<R1, Db>
			: never
		: DropItems<Tokens, Db, false>

type DropItems<Tokens extends ParserMonad, Db extends JsqlDatabaseShape, IfExists extends boolean> =
	ParseSignatureRef<Tokens, Db> extends [infer R extends ParserMonad, infer H, infer N, infer K]
		? [H, N, K] extends [infer Home extends boolean, infer Name extends string, infer Key extends string | null]
			? (Home extends true ? DropFunction<Db, Lowercase<Name>, Key, IfExists, Name> : [Db, null]) extends [
					infer Db1 extends JsqlDatabaseShape,
					infer E,
				]
				? E extends DbtyperErrorShape
					? SkipFailedStatement<R, Db, E>
					: WordOf<PeekToken<R>> extends ","
						? DropItems<SkipToken<R>, Db1, IfExists>
						: ParseSkipStatement<R, Db1> // CASCADE | RESTRICT
				: never
			: H extends DbtyperErrorShape
				? SkipFailedStatement<R, Db, H>
				: ParseSkipStatement<R, Db>
		: never

/** At the token after `FUNCTION` of ALTER. */
export type ParseAlterFunction<Tokens extends ParserMonad, Db extends JsqlDatabaseShape> =
	ParseSignatureRef<Tokens, Db> extends [infer R extends ParserMonad, infer H, infer N, infer K]
		? [H, N, K] extends [infer Home extends boolean, infer Name extends string, infer Key extends string | null]
			? Home extends true
				? WordOf<PeekToken<R>> extends "rename"
					? AlterRename<SkipToken<R>, Db, Name, Key>
					: ParseSkipStatement<R, Db>
				: ParseSkipStatement<R, Db>
			: H extends DbtyperErrorShape
				? SkipFailedStatement<R, Db, H>
				: ParseSkipStatement<R, Db>
		: never

/** `TO new_name`, at the token after RENAME. */
type AlterRename<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Name extends string,
	Key extends string | null,
> =
	WordOf<PeekToken<Tokens>> extends "to"
		? SkipToken<Tokens> extends infer R1 extends ParserMonad
			? PeekToken<R1> extends WordToken<infer New extends string>
				? RenameFunction<Db, Lowercase<Name>, Key, Name, New> extends [
						infer Db1 extends JsqlDatabaseShape,
						infer E,
					]
					? E extends DbtyperErrorShape
						? SkipFailedStatement<R1, Db, E>
						: ParseSkipStatement<SkipToken<R1>, Db1>
					: never
				: ParseSkipStatement<R1, Db>
			: never
		: ParseSkipStatement<Tokens, Db>
