/**
 * PostgreSQL extensions dbtyper types (PGT-55, DLCT-4): data rows, one place. An extension's names are known to the
 * statements after its `CREATE EXTENSION` in the chain (`extensions` of the database state); no other extension is
 * typed (PGT-Q19). The facts a dialect has no such extension for come from the dialect fact `userTypes` (PostgreSQL).
 */
import type { DbtyperErrorShape, Errors, FormatError, TokenPlace } from "../dbtyper-error.ts"
import type { ErrorUpTo, ParserMonad, PeekToken } from "../lexer/parser-monad.ts"
import type { SkipFailedExpression } from "../parser/skip-statement.ts"
import type { DialectFact } from "./dialect.ts"
import type { ReplaceProp } from "./type-utils.ts"

/** The extensions that are typed: the name `CREATE EXTENSION` gives. */
type TypedExtensions = "vector"

/** PGT-55: the type names (lower case, as read) each typed extension brings, and the error naming the extension. */
type ExtensionTypeRows = {
	vector: "vector" | "halfvec" | "sparsevec"
}

/** PGT-59: the function names each typed extension brings (pgvector ≥ 0.7). */
type ExtensionFunctionRows = {
	vector:
		| "l2_distance"
		| "inner_product"
		| "cosine_distance"
		| "l1_distance"
		| "hamming_distance"
		| "jaccard_distance"
		| "vector_dims"
		| "vector_norm"
		| "l2_norm"
		| "l2_normalize"
		| "binary_quantize"
		| "subvector"
}

/** PGT-58: every type name an extension brings (an array value for such a parameter is 2509, not 2512's list hint). */
export type ExtensionTypeName = ExtensionTypeRows[TypedExtensions]

/** PGT-57: the operator symbols each typed extension brings (`<->` is also tsquery's, so it is not listed). */
type ExtensionOperatorRows = {
	vector: "<#>" | "<=>" | "<+>" | "<~>" | "<%>"
}

type ExtensionNameRows = { type: ExtensionTypeRows; function: ExtensionFunctionRows; operator: ExtensionOperatorRows }

/** The error of an extension name used before its `CREATE EXTENSION` (PGT-55); one row per typed extension. */
type ExtensionNeededError<E extends TypedExtensions, Name extends string> = E extends "vector"
	? FormatError<Errors["EXTENSION_NEEDED_PGVECTOR"], [Name]>
	: never

/** The extension a type name (`Kind` "type") or function name ("function") comes from, `never` for a built-in name. */
type ExtensionOfName<Name extends string, Kind extends keyof ExtensionNameRows> = {
	[E in TypedExtensions]: Name extends ExtensionNameRows[Kind][E] ? E : never
}[TypedExtensions]

/** The extensions of a database state. */
type ExtensionsOf<Db> = Db extends { extensions: infer E extends string } ? E : never

/**
 * PGT-55: `Name` (a written type name or a function name) of an extension the chain has not created: its error
 * (`dbtyper:3660`); `null` when the name is built in or its extension is created. Also for the functions (PGT-59) and operators (PGT-57).
 */
export type ExtensionNameError<Db, Name extends string, Kind extends keyof ExtensionNameRows = "type"> =
	DialectFact<Db, "userTypes"> extends true
		? ExtensionOfName<Name, Kind> extends infer E extends TypedExtensions
			? [E] extends [never]
				? null
				: E extends ExtensionsOf<Db>
					? null
					: ExtensionNeededError<E, Name>
			: null
		: null

/** The database state after `CREATE EXTENSION <Name>`: a typed extension is added, any other stays unknown (PGT-21). */
export type DbWithExtension<Db, Name extends string> = Name extends TypedExtensions
	? ReplaceProp<Db, "extensions", ExtensionsOf<Db> | Name> extends infer R
		? R
		: never
	: Db

/** PGT-55: the first word of a written cast type (`halfvec(3)`, `halfvec ( 3 )`, `vector[]`, `vector[3]`): its type name. */
type CastTypeBaseName<N extends string> = N extends `${infer W}[${string}`
	? CastTypeBaseName<W>
	: N extends `${infer W}(${string}`
		? CastTypeBaseName<W>
		: N extends `${infer W} ${string}`
			? W
			: N

/** PGT-55: the error of a cast to a written type name of an extension the chain has not created, else `null`. */
export type CastExtensionError<Db, N extends string> = ExtensionNameError<Db, CastTypeBaseName<N>>

/**
 * PGT-55: the statement failed at extension error `E`, placed at the type name (ERR-14, #393): from the token with the
 * text `At` after it (when known) up to the token before `AfterWords`, `▶halfvec◀(2)`.
 */
export type SkipFailedExtensionName<
	AfterWords extends ParserMonad,
	E extends DbtyperErrorShape,
	At,
> = SkipFailedExpression<
	AfterWords,
	At extends string ? ErrorUpTo<E, TokenPlace<At, "token">, PeekToken<AfterWords, "place">> : E
>
