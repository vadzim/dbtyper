/**
 * User-declared SQL functions (FN-36…FN-46, RUN-50): the public `functions` map of `sqlMigrations` and the one internal
 * catalog shape ({@link FunctionSignature}) that every source of declarations fills: the map (normalized here) and, on
 * PostgreSQL, `CREATE FUNCTION` in a migration (FN-47). The resolver reads only the internal shape
 * (src/parser/declared-functions.ts), so a source never needs its own resolver.
 */
import type { DbtyperErrorShape, Errors, FormatError } from "../dbtyper-error.ts"
import type { IsCatalogFunction } from "../parser/function-catalog.ts"
import type { Dialects, DialectName } from "./dialect.ts"
import type { SqlTypeShape } from "./sql-type-shape.ts"

/** FN-37: an SQL type name of the chain's dialect, as a column would be declared in `CREATE TABLE`. */
type SqlTypeName = string

/** FN-37, FN-42, FN-43: what a declared function returns. */
type SqlFunctionReturns =
	SqlTypeName | { readonly setof: SqlTypeName } | { readonly table: { readonly [column: string]: SqlTypeName } }

/** FN-37: one declaration (one overload, FN-40). */
type SqlFunctionDeclaration = {
	readonly args: readonly SqlTypeName[]
	readonly returns: SqlFunctionReturns
	readonly variadic?: SqlTypeName
	readonly nullable?: "args" | boolean
	readonly kind?: "scalar" | "aggregate" | "window"
}

/** FN-36: the `functions` option of `sqlMigrations`: name -> declaration, or the overloads of the name (FN-40). */
export type SqlFunctionDeclarations = {
	readonly [name: string]: SqlFunctionDeclaration | readonly SqlFunctionDeclaration[]
}

/**
 * A type of a signature: a type name still to be read in the schema of the query (the map, FN-44: its enums are known
 * only there), or a type already read (`CREATE FUNCTION` reads its types where it stands, FN-48).
 */
export type SignatureType = string | SqlTypeShape

/**
 * One signature of the internal function catalog. `name`: as written, for messages; `nullable` "args" (CORE-2, a
 * `STRICT` function), "always" or "never" (FN-39); `untyped`: a type dbtyper does not type, the call is an error
 * (FN-51); `key`, `hidden`: see below.
 */
export type FunctionSignature = {
	name: string
	args: readonly SignatureType[]
	variadic: SignatureType | null
	returns: SignatureType | { setof: SignatureType } | { table: { [column: string]: SignatureType } }
	nullable: "args" | "always" | "never"
	kind: "scalar" | "aggregate" | "window"
	untyped?: string
	/** FN-52: the argument types of a `CREATE FUNCTION`, its identity for `CREATE OR REPLACE`, `DROP` and `ALTER`. */
	key?: string
	/** FN-51: a trigger function: known to DROP and ALTER, never callable. */
	hidden?: true
}

/** The internal function catalog of a chain: lower-case name -> its overloads in order (FN-40, FN-45). */
export type FunctionSignatures = { [name: string]: readonly FunctionSignature[] }

/** The overloads of one map entry, in the internal shape. */
type MapEntrySignatures<Name extends string, E> = E extends readonly SqlFunctionDeclaration[]
	? { [I in keyof E]: MapSignature<Name, E[I]> }
	: E extends SqlFunctionDeclaration
		? readonly [MapSignature<Name, E>]
		: readonly []

type MapSignature<Name extends string, D> = D extends SqlFunctionDeclaration
	? {
			name: Name
			args: D["args"]
			variadic: D extends { variadic: infer V extends string } ? V : null
			returns: D["returns"]
			nullable: D extends { nullable: infer N } ? MapNullable<N> : DefaultNullable<D>
			kind: D extends { kind: infer K extends string } ? K : "scalar"
		}
	: never

type MapNullable<N> = N extends true ? "always" : N extends false ? "never" : "args"

/** FN-39: a declared aggregate is nullable by default (no rows give NULL, CORE-30), others follow their arguments. */
type DefaultNullable<D> = D extends { kind: "aggregate" } ? "always" : "args"

/** FN-36, FN-45: the `functions` map in the internal shape, keyed by the lower-case name. */
type MapFunctionSignatures<F> = {
	[K in keyof F & string as Lowercase<K>]: MapEntrySignatures<K, F[K]>
}

/** A chain state with the `functions` map (RUN-50); an empty map leaves the state as it was (FN-45). */
export type WithFunctionMap<F> = [keyof F] extends [never] ? {} : { functionMap: MapFunctionSignatures<F> }

/** The result form of a `returns` (FN-40: overloads of one name share it). */
type ReturnsForm<R> = R extends { table: unknown } ? "table" : R extends { setof: unknown } ? "setof" : "type"

type EntryList<E> = E extends readonly SqlFunctionDeclaration[] ? E : readonly [E]

/** FN-44: whether the overloads of one entry differ in kind or result form. */
type OverloadsDiffer<E> =
	EntryList<E> extends readonly [infer H, ...infer T]
		? T[number] extends never
			? false
			: [KindOf<T[number]>] extends [KindOf<H>]
				? [KindOf<H>] extends [KindOf<T[number]>]
					? [ReturnsForm<RetOf<T[number]>>] extends [ReturnsForm<RetOf<H>>]
						? [ReturnsForm<RetOf<H>>] extends [ReturnsForm<RetOf<T[number]>>]
							? false
							: true
						: true
					: true
				: true
		: false

type KindOf<D> = D extends { kind: infer K } ? K : "scalar"
type RetOf<D> = D extends { returns: infer R } ? R : never

/**
 * FN-44: the first wrong declaration of the map: a name of the dialect catalog (3624) or overloads that differ in kind
 * or result form (3626); `null` when all are fine. Unknown type names are reported where the function is called.
 */
export type FunctionMapError<F, D extends DialectName> = FirstMapError<F, D, keyof F & string>

type FirstMapError<F, D extends DialectName, K extends string> = [K] extends [never]
	? null
	: {
				[N in K]: IsCatalogFunction<Dialects[D]["functionCatalog"], Lowercase<N>> extends true
					? FormatError<Errors["DECLARED_FUNCTION_IS_BUILT_IN"], [N, Dialects[D]["title"]]>
					: N extends keyof F
						? OverloadsDiffer<F[N]> extends true
							? FormatError<Errors["DECLARED_OVERLOADS_DIFFER"], [N]>
							: null
						: null
		  }[K] extends infer E
		? [Extract<E, DbtyperErrorShape>] extends [never]
			? null
			: Extract<E, DbtyperErrorShape>
		: never
