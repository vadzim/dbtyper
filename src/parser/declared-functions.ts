/**
 * Declared functions in the function catalog (FN-36…FN-53): a chain's declared functions (the `functions` map and,
 * on PostgreSQL, `CREATE FUNCTION`; one internal shape, `FunctionSignatures` of src/core/sql-functions.ts) join the
 * dialect's catalog as rows of the one row grammar (function-catalog.ts), so every reader of the catalog (calls,
 * grouping, FROM items, parameter types) sees them with no special case. A declared row is
 * `[result, nulls, kind, null, params, signature]`: the result is a type already read (a `SqlTypeShape`), or the error
 * that reading its types gave (FN-44, 3625).
 */
import type { DbDialectSyntax, DialectFact, ComparisonClassesOf } from "../core/dialect.ts"
import type { FunctionSignature, FunctionSignatures, SignatureType } from "../core/sql-functions.ts"
import type { NonNull, SqlTypeShape, SqlUnknown } from "../core/sql-type-shape.ts"
import type { DbtyperErrorShape, Errors, FormatError } from "../dbtyper-error.ts"
import type { CreateParserMonad, ParserMonad, PeekToken } from "../lexer/parser-monad.ts"
import type { TokenEot } from "../lexer/sql-lexer.ts"
import type { ParseSqlType } from "./parse-sql-type-words.ts"
import type { SameComparisonClass } from "./resolve-expression-compare.ts"

/** FN-53: the declared signatures of a chain: those of `CREATE FUNCTION`, a map entry of the same name winning. */
type DeclaredSignatures<Db> = Db extends { functionMap: infer M extends object }
	? Db extends { functions: infer C extends object }
		? { [K in keyof C | keyof M]: K extends keyof M ? M[K] : K extends keyof C ? C[K] : never }
		: M
	: Db extends { functions: infer C extends object }
		? C
		: {}

/**
 * The function catalog of a chain (the `functionCatalog` fact of its dialect), with its declared functions as rows
 * (`declared`) and its declared table functions as `tables` (FN-42); a chain without declarations reads the dialect's
 * catalog as it is (FN-45).
 */
export type FunctionCatalogOf<Db> = Db extends { functionMap: object } | { functions: object }
	? DeclaredSignatures<Db> extends infer S extends FunctionSignatures
		? DialectFact<Db, "functionCatalog"> & { declared: DeclaredRows<Db, S>; tables: DeclaredTables<Db, S> }
		: never
	: DialectFact<Db, "functionCatalog">

type DeclaredRows<Db, S extends FunctionSignatures> = {
	[K in keyof S]: OverloadRows<Db, S[K]>
}

/** Homomorphic over the overload list `L` (a type parameter), so a tuple stays a tuple. */
type OverloadRows<Db, L> = { [I in keyof L]: SignatureRow<Db, L[I]> }

/** One signature as a catalog row. */
type SignatureRow<Db, Sig> = Sig extends FunctionSignature
	? [
			SignatureResult<Db, Sig>,
			Sig["nullable"] extends "always" ? "null" : Sig["nullable"] extends "never" ? "non-null" : "args",
			Sig["returns"] extends { table: unknown } ? "table" : Sig["kind"],
			null,
			SignatureParams<Db, Sig>,
			Sig,
		]
	: never

/** The result type of a signature (the element type of a `setof`, FN-43), or the first type error of the signature. */
type SignatureResult<Db, Sig extends FunctionSignature> =
	SignatureTypeError<Db, Sig> extends infer E extends DbtyperErrorShape
		? E
		: Sig["returns"] extends { table: unknown }
			? SqlUnknown
			: Sig["returns"] extends { setof: infer T }
				? NonNullRead<Db, T, Sig["name"]>
				: NonNullRead<Db, Sig["returns"], Sig["name"]>

/** The first type of the signature that does not read (arguments, variadic, result, table columns), or `null`. */
type SignatureTypeError<Db, Sig extends FunctionSignature> = FirstReadError<
	Db,
	readonly [
		...Sig["args"],
		...(Sig["variadic"] extends SignatureType ? [Sig["variadic"]] : []),
		...(Sig["returns"] extends { table: infer T }
			? TableTypes<T>
			: Sig["returns"] extends { setof: infer T }
				? [T]
				: [Sig["returns"]]),
	],
	Sig["name"]
>

type TableTypes<T> = UnionToList<T[keyof T]>

/** The types of a table's columns as a list (order does not matter: only the first error is wanted). */
type UnionToList<U> = [U] extends [never] ? [] : [U]

type FirstReadError<Db, Ts extends readonly unknown[], Name extends string> = Ts extends readonly [infer H, ...infer T]
	? ReadTypes<Db, H, Name> extends infer E extends DbtyperErrorShape
		? E
		: FirstReadError<Db, T, Name>
	: null

/** A union of types read one by one: the first error, else `null`. */
type ReadTypes<Db, U, Name extends string> =
	Extract<U extends unknown ? ReadType<Db, U, Name> : never, DbtyperErrorShape> extends infer E
		? [E] extends [never]
			? null
			: E
		: null

type NonNullRead<Db, T, Name extends string> =
	ReadType<Db, T, Name> extends infer S ? (S extends SqlTypeShape ? NonNull<S> : S) : never

/** CORE-6: the types parameters get as arguments: the `args`, then the `variadic` type repeated (SQLT-75's form). */
type SignatureParams<Db, Sig extends FunctionSignature> = Sig["variadic"] extends SignatureType
	? { head: ArgShapes<Db, Sig>; cycle: [NonNullRead<Db, Sig["variadic"], Sig["name"]>] }
	: ArgShapes<Db, Sig>

type ArgShapes<Db, Sig extends FunctionSignature> = ReadArgs<Db, Sig["args"], Sig["name"]>

type ReadArgs<Db, A, Name extends string> = { -readonly [I in keyof A]: NonNullRead<Db, A[I], Name> }

/**
 * FN-37: a declared type: a type name is read as a column type of the schema of the query (`text not null` keeps its
 * NOT NULL, FN-42); a name that is no type of the dialect or the schema is 3625 (FN-44).
 */
export type ReadType<Db, T, Name extends string> = T extends SqlTypeShape
	? T
	: T extends string
		? ParseSqlType<CreateParserMonad<T, DbDialectSyntax<Db>>, Db> extends [infer R extends ParserMonad, infer Shape]
			? Shape extends SqlTypeShape
				? PeekToken<R> extends TokenEot
					? IsKnownType<Db, Shape> extends true
						? Shape
						: UnknownTypeError<T, Name>
					: UnknownTypeError<T, Name>
				: UnknownTypeError<T, Name>
			: never
		: never

type UnknownTypeError<T extends string, Name extends string> = FormatError<
	Errors["UNKNOWN_TYPE_IN_FUNCTION_DECLARATION"],
	[T, Name]
>

/** The dialect's `functionTypeNames` fact: "any" (SQLite, every name has an affinity) or the type names it knows. */
type IsKnownType<Db, S extends SqlTypeShape> =
	DialectFact<Db, "functionTypeNames"> extends infer Names
		? [Names] extends ["any"]
			? true
			: S["type"] extends "enum"
				? true
				: S extends { type: "array"; arg: infer E extends SqlTypeShape }
					? IsKnownType<Db, E>
					: S["type"] extends Names
						? true
						: false
		: never

/** FN-42: the columns of the declared table functions (of the first overload). */
type DeclaredTables<Db, S extends FunctionSignatures> = {
	[K in keyof S as S[K][0]["returns"] extends { table: unknown } ? K : never]: S[K][0]["returns"] extends {
		table: infer T
	}
		? {
				-readonly [C in keyof T]: ReadType<Db, T[C], S[K][0]["name"]> extends infer Col extends SqlTypeShape
					? Col
					: SqlUnknown
			}
		: never
}

/** FN-43: the declared names that return `setof` a type: one-column FROM items (as `unnest`, PGT-32). */
export type DeclaredSetofName<Db> = {
	[K in keyof DeclaredSignatures<Db>]: DeclaredSignatures<Db>[K] extends readonly [
		{ returns: { setof: unknown } },
		...unknown[],
	]
		? K
		: never
}[keyof DeclaredSignatures<Db>] &
	string

/** The number of arguments a signature takes: `[min, variadic]`. */
type CountFits<Sig, N extends number> = Sig extends { args: infer A extends readonly unknown[]; variadic: infer V }
	? V extends null
		? A["length"] extends N
			? true
			: false
		: AtLeast<N, A["length"]>
	: false

type AtLeast<N extends number, Min extends number, Acc extends readonly unknown[] = []> = Acc["length"] extends N
	? Acc["length"] extends Min
		? true
		: false
	: Acc["length"] extends Min
		? true
		: AtLeast<N, Min, [...Acc, unknown]>

/** CORE-6, FN-40: the row a call of `N` arguments uses for parameter types: the first overload whose count fits. */
export type DeclaredRowByCount<Rows, N extends number> = Rows extends readonly [infer H, ...infer T]
	? H extends readonly [unknown, unknown, unknown, unknown, unknown, infer Sig]
		? CountFits<Sig, N> extends true
			? H
			: DeclaredRowByCount<T, N>
		: never
	: never

/**
 * FN-38, FN-40, FN-51: the overload a call uses: the first whose count fits and whose arguments are all compatible
 * (EXPR-26; a NULL literal fits everywhere). No count fits: 3621 naming the counts; a count fits but no types do:
 * 3622 against the first overload with that count; an overload with a type dbtyper does not type is 3627 when the
 * call would use it.
 */
export type PickDeclaredRow<Rows, Args extends readonly SqlTypeShape[], Asts extends readonly unknown[], Db> =
	CountFitting<Rows, Args["length"]> extends infer Fit extends readonly unknown[]
		? Fit extends readonly []
			? Rows extends readonly [infer First, ...unknown[]]
				? FormatError<
						Errors["DECLARED_FUNCTION_ARGUMENT_COUNT"],
						[SigName<First>, CountsText<Rows>, `${Args["length"]}`]
					>
				: never
			: FirstFitting<Fit, Args, Asts, Db> extends infer Row
				? [Row] extends [never]
					? Fit extends readonly [infer F, ...unknown[]]
						? RowError<F, Args, Asts, Db>
						: never
					: Row
				: never
		: never

type CountFitting<Rows, N extends number> = Rows extends readonly [infer H, ...infer T]
	? H extends readonly [unknown, unknown, unknown, unknown, unknown, infer Sig]
		? CountFits<Sig, N> extends true
			? readonly [H, ...CountFitting<T, N>]
			: CountFitting<T, N>
		: readonly []
	: readonly []

type FirstFitting<
	Rows,
	Args extends readonly SqlTypeShape[],
	Asts extends readonly unknown[],
	Db,
> = Rows extends readonly [infer H, ...infer T]
	? RowError<H, Args, Asts, Db> extends null
		? H
		: FirstFitting<T, Args, Asts, Db>
	: never

/** `null` when the row takes the arguments; else its error (a type error of the signature first, then 3627, 3622). */
type RowError<Row, Args extends readonly SqlTypeShape[], Asts extends readonly unknown[], Db> = Row extends readonly [
	infer Result,
	unknown,
	unknown,
	unknown,
	infer Params,
	infer Sig extends FunctionSignature,
]
	? Result extends DbtyperErrorShape
		? Result
		: Sig extends { untyped: infer U extends string }
			? FormatError<Errors["SIGNATURE_IS_NOT_TYPED"], [Sig["name"], U, Sig["name"]]>
			: ArgsError<Sig, Params, Args, Asts, Db, 0>
	: never

type ParamAt<Params, I extends number> = Params extends { head: infer H extends readonly unknown[]; cycle: [infer V] }
	? `${I}` extends keyof H
		? H[I]
		: V
	: Params extends readonly unknown[]
		? Params[I]
		: never

type ArgsError<
	Sig extends FunctionSignature,
	Params,
	Args extends readonly SqlTypeShape[],
	Asts extends readonly unknown[],
	Db,
	I extends number,
	Count extends readonly unknown[] = [],
> = Args extends readonly [infer A extends SqlTypeShape, ...infer T extends readonly SqlTypeShape[]]
	? ParamAt<Params, I> extends infer D extends SqlTypeShape
		? A["type"] extends "null" | "param-probe"
			? ArgsError<Sig, Params, T, Asts, Db, [...Count, 0]["length"], [...Count, 0]>
			: SameComparisonClass<A, D, Asts[I], never, ComparisonClassesOf<Db>> extends true
				? ArgsError<Sig, Params, T, Asts, Db, [...Count, 0]["length"], [...Count, 0]>
				: FormatError<
						Errors["DECLARED_FUNCTION_ARGUMENT_TYPE"],
						[`${[...Count, 0]["length"]}`, Sig["name"], TypeText<D>, TypeText<A>]
					>
		: ArgsError<Sig, Params, T, Asts, Db, [...Count, 0]["length"], [...Count, 0]>
	: null

type TypeText<S> = S extends { type: "array"; arg: infer E }
	? `${TypeText<E>}[]`
	: S extends { type: "enum"; arg: readonly [infer N extends string, ...unknown[]] }
		? N
		: S extends { type: infer T extends string }
			? T
			: "unknown"

type SigName<Row> = Row extends readonly [unknown, unknown, unknown, unknown, unknown, { name: infer N extends string }]
	? N
	: ""

/** FN-38, FN-40: "1 argument", "at least 1 argument", "1 or 2 arguments". */
type CountsText<Rows> =
	CountList<Rows> extends infer L extends readonly string[]
		? L extends readonly [infer Only extends string]
			? `${Only} ${Only extends "1" | "at least 1" ? "argument" : "arguments"}`
			: `${JoinOr<L>} arguments`
		: never

type CountList<Rows, Acc extends readonly string[] = []> = Rows extends readonly [infer H, ...infer T]
	? H extends readonly [unknown, unknown, unknown, unknown, unknown, infer Sig]
		? Sig extends { args: infer A extends readonly unknown[]; variadic: infer V }
			? (V extends null ? `${A["length"]}` : `at least ${A["length"]}`) extends infer C extends string
				? C extends Acc[number]
					? CountList<T, Acc>
					: CountList<T, [...Acc, C]>
				: never
			: CountList<T, Acc>
		: CountList<T, Acc>
	: Acc

type JoinOr<L extends readonly string[]> = L extends readonly [infer A extends string, infer B extends string]
	? `${A} or ${B}`
	: L extends readonly [infer A extends string, ...infer T extends readonly string[]]
		? `${A}, ${JoinOr<T>}`
		: ""

/** FN-42: a declared table function used outside FROM. */
export type TableFunctionOutsideFrom<Name extends string> = FormatError<Errors["TABLE_FUNCTION_OUTSIDE_FROM"], [Name]>

/** Whether `L` is a declared name of the catalog `C`. */
export type IsDeclaredFunction<C, L extends string> = C extends { declared: infer D }
	? L extends keyof D
		? true
		: false
	: false

/** FN-46: whether the chain declares `regexp` with two arguments (then `x REGEXP y` is the call `regexp(y, x)`). */
export type DeclaresRegexp<Db> =
	DeclaredSignatures<Db> extends { regexp: infer L extends readonly unknown[] }
		? Extract<L[number], { args: readonly [unknown, unknown] }> extends never
			? false
			: true
		: false
