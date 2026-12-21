/**
 * The functions `CREATE FUNCTION` declares (FN-47…FN-52): the `functions` entry of the chain state, lower-case name ->
 * overloads in the internal catalog shape (`FunctionSignature`, src/core/sql-functions.ts). Overloads are keyed by
 * their argument types (`key`); these are the add, replace, drop and rename operations on it.
 */
import type { DialectFact } from "../core/dialect.ts"
import type { JsqlDatabaseShape } from "../core/jsql-shapes.ts"
import type { JsqlDbSetProp } from "../core/jsql-utils.ts"
import type { FunctionSignature } from "../core/sql-functions.ts"
import type { OmitProp, ReplaceProp } from "../core/type-utils.ts"
import type { DbtyperErrorShape, Errors, FormatError } from "../dbtyper-error.ts"
import type { IsBuiltinFunction } from "./function-catalog.ts"

/** The functions the chain's `CREATE FUNCTION` statements declared. */
type CreatedFunctions<Db> = Db extends { functions: infer F extends object } ? F : {}

type OverloadsOf<Db, L extends string> =
	CreatedFunctions<Db> extends infer F
		? L extends keyof F
			? F[L] extends infer List extends readonly FunctionSignature[]
				? List
				: readonly []
			: readonly []
		: never

type SetOverloads<
	Db extends JsqlDatabaseShape,
	L extends string,
	List extends readonly FunctionSignature[],
> = List extends readonly []
	? JsqlDbSetProp<Db, "functions", OmitProp<CreatedFunctions<Db>, L>>
	: JsqlDbSetProp<Db, "functions", ReplaceProp<CreatedFunctions<Db>, L, List>>

type HasKey<List extends readonly FunctionSignature[], Key extends string> = Key extends List[number]["key"]
	? true
	: false

/** `List` with the overloads of `Key` replaced by `New` (in place of the first of them). */
type ReplaceKey<
	List extends readonly FunctionSignature[],
	Key extends string,
	New extends readonly FunctionSignature[],
	Done extends boolean = false,
> = List extends readonly [infer H extends FunctionSignature, ...infer T extends readonly FunctionSignature[]]
	? H["key"] extends Key
		? Done extends true
			? ReplaceKey<T, Key, New, true>
			: [...New, ...ReplaceKey<T, Key, New, true>]
		: [H, ...ReplaceKey<T, Key, New, Done>]
	: []

type WithoutKey<List extends readonly FunctionSignature[], Key extends string> = List extends readonly [
	infer H extends FunctionSignature,
	...infer T extends readonly FunctionSignature[],
]
	? H["key"] extends Key
		? WithoutKey<T, Key>
		: [H, ...WithoutKey<T, Key>]
	: []

type FormOf<S extends FunctionSignature> = S["returns"] extends { table: unknown }
	? "table"
	: S["returns"] extends { setof: unknown }
		? "setof"
		: "type"

/** FN-52 with FN-40: all overloads of a name share the kind and the result form. */
type OverloadsAgree<List extends readonly FunctionSignature[]> = List extends readonly [
	infer H extends FunctionSignature,
	...infer T extends readonly FunctionSignature[],
]
	? [T[number]] extends [never]
		? true
		: [T[number]["kind"]] extends [H["kind"]]
			? [FormOf<T[number]>] extends [FormOf<H>]
				? true
				: false
			: false
	: true

/**
 * FN-47, FN-52, FN-53: declare the overloads `New` (one per argument count a default allows) of `L` with key `Key`:
 * a new key adds them after the existing ones; the same key is 3628, unless `Replace`. A built-in name changes
 * nothing. Returns `[db, error | null]`.
 */
export type DeclareFunction<
	Db extends JsqlDatabaseShape,
	L extends string,
	Key extends string,
	New extends readonly FunctionSignature[],
	Replace extends boolean,
	Shown extends string,
> =
	IsBuiltinFunction<DialectFact<Db, "functionCatalog">, L> extends true
		? [Db, null]
		: OverloadsOf<Db, L> extends infer List extends readonly FunctionSignature[]
			? HasKey<List, Key> extends true
				? Replace extends true
					? Checked<Db, L, ReplaceKey<List, Key, New>, Shown>
					: [Db, FormatError<Errors["FUNCTION_ALREADY_EXISTS"], [`${Shown}(${Key})`]>]
				: Checked<Db, L, [...List, ...New], Shown>
			: never

type Checked<
	Db extends JsqlDatabaseShape,
	L extends string,
	List extends readonly FunctionSignature[],
	Shown extends string,
> =
	OverloadsAgree<List> extends true
		? [SetOverloads<Db, L, List>, null]
		: [Db, FormatError<Errors["DECLARED_OVERLOADS_DIFFER"], [Shown]>]

/**
 * FN-52: the key `Key` of `L`, or (`Key` null) its only key: `[key]`, or the 3629 error. `IfExists`: a missing
 * function is `[null]`, a no-op.
 */
type FindKey<Db, L extends string, Key extends string | null, IfExists extends boolean, Shown extends string> =
	OverloadsOf<Db, L> extends infer List extends readonly FunctionSignature[]
		? Key extends string
			? HasKey<List, Key> extends true
				? [Key]
				: IfExists extends true
					? [null]
					: FormatError<Errors["FUNCTION_DOES_NOT_EXIST"], [`${Shown}(${Key}) does not exist`]>
			: [List[number]["key"]] extends [never]
				? IfExists extends true
					? [null]
					: FormatError<Errors["FUNCTION_DOES_NOT_EXIST"], [`${Shown} does not exist`]>
				: IsSingle<List[number]["key"]> extends true
					? [List[number]["key"] & string]
					: FormatError<
							Errors["FUNCTION_DOES_NOT_EXIST"],
							[`${Shown} is not unique; give its argument types`]
						>
		: never

type IsSingle<U, A = U> = [U] extends [never] ? false : U extends unknown ? ([A] extends [U] ? true : false) : never

/** FN-52: `DROP FUNCTION`: removes the overloads of one key. Returns `[db, error | null]`. */
export type DropFunction<
	Db extends JsqlDatabaseShape,
	L extends string,
	Key extends string | null,
	IfExists extends boolean,
	Shown extends string,
> =
	FindKey<Db, L, Key, IfExists, Shown> extends infer K
		? K extends DbtyperErrorShape
			? [Db, K]
			: K extends [infer Found extends string]
				? [SetOverloads<Db, L, WithoutKey<OverloadsOf<Db, L>, Found>>, null]
				: [Db, null]
		: never

type Renamed<
	List extends readonly FunctionSignature[],
	Key extends string,
	Name extends string,
> = List extends readonly [infer H extends FunctionSignature, ...infer T extends readonly FunctionSignature[]]
	? H["key"] extends Key
		? [Rename<H, Name>, ...Renamed<T, Key, Name>]
		: Renamed<T, Key, Name>
	: []

type Rename<S extends FunctionSignature, Name extends string> = { [K in keyof S]: K extends "name" ? Name : S[K] }

/** FN-52: `ALTER FUNCTION … RENAME TO`: the overloads of one key move to the new name (after its own). */
export type RenameFunction<
	Db extends JsqlDatabaseShape,
	L extends string,
	Key extends string | null,
	Shown extends string,
	NewName extends string,
> =
	FindKey<Db, L, Key, false, Shown> extends infer K
		? K extends DbtyperErrorShape
			? [Db, K]
			: K extends [infer Found extends string]
				? SetOverloads<Db, L, WithoutKey<OverloadsOf<Db, L>, Found>> extends infer Db1 extends JsqlDatabaseShape
					? Checked<
							Db1,
							Lowercase<NewName>,
							[...OverloadsOf<Db1, Lowercase<NewName>>, ...Renamed<OverloadsOf<Db, L>, Found, NewName>],
							NewName
						>
					: never
				: [Db, null]
		: never
