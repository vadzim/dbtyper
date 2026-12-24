import type { DbtyperErrorShape, Errors, FormatError } from "../dbtyper-error.ts"
import type { FunctionCatalogFacts } from "../core/dialect-statement-facts.ts"
import type { CoalesceJsonArgs } from "../core/json-shape-union.ts"
import type { Nullable, SqlArray, SqlTypeShape, NonNull } from "../core/sql-type-shape.ts"
import type { OperatorResultCodes } from "./function-catalog-operators.ts"
import type { CommonTypeName, WiderNumeric } from "./common-numeric-type.ts"

/**
 * The result of a catalog row: the result codes of the row grammar (see function-catalog.ts) and the nullability
 * names, each a table keyed by its code or name ({@link ResultCodes}, {@link NullRules}), one grammar for every
 * dialect; the dialect only picks the widening and `sum` rules.
 */

/**
 * What two unlike, non-numeric argument types give: the first one, or both (`unlikeTypes: "union"`, CORE-21: SQLite's
 * `coalesce`, `ifnull`, `iif` and two-argument `max`/`min` hand back whichever argument was chosen, #414).
 */
type UnlikeTypes<C extends FunctionCatalogFacts, A extends string, B extends string> = C["unlikeTypes"] extends "union"
	? A | B
	: A

/** The type names an argument stands for: the names of a choice ({@link ChoiceShape}), else its type. */
type ChoiceNames<S extends SqlTypeShape> = S["arg"] extends { choice: infer U extends string } ? U : S["type"]

/** Common type of argument types (EXPR-20, {@link CommonTypeName}): null literals are ignored. */
type CommonType<
	C extends FunctionCatalogFacts,
	Args extends readonly SqlTypeShape[],
	Acc extends string = never,
> = Args extends readonly [infer H extends SqlTypeShape, ...infer T extends readonly SqlTypeShape[]]
	? H["type"] extends "null"
		? CommonType<C, T, Acc>
		: [Acc] extends [never]
			? CommonType<C, T, ChoiceNames<H>>
			: CommonType<
					C,
					T,
					CommonTypeName<
						C["numericOrder"],
						Acc,
						ChoiceNames<H>,
						UnlikeTypes<C, Acc, ChoiceNames<H>>,
						C["numericChoices"]
					>
				>
	: [Acc] extends [never]
		? "null"
		: Acc

/**
 * CORE-21 (#414): the shape of a common type `T`: one type name, or for a union of names (`unlikeTypes: "union"`) the
 * dialect's any-type, which every comparison class takes, carrying the names as `arg: { choice: T }`; the row is typed
 * by the union of their TS types (src/core/sql-to-ts-conversion.ts).
 */
type ChoiceShape<C extends FunctionCatalogFacts, T extends string> =
	true extends IsUnionMember<T> ? { type: C["anyType"]; arg: { choice: T }; nullable: false } : Shape<T>

type IsUnionMember<T, U = T> = T extends unknown ? ([U] extends [T] ? false : true) : never

/**
 * FN-8, #330: COALESCE's value shape. PostgreSQL resolves it like CASE (docs 10.5, `pg_typeof(coalesce(qty, big))` is
 * `bigint`), so the first non-NULL-literal argument's own shape (enum labels, array elements) is kept unless a later
 * argument's numeric type is wider (the dialect's `numericOrder`, {@link WiderNumeric}); then that one.
 */
type FirstValue<
	C extends FunctionCatalogFacts,
	Args extends readonly SqlTypeShape[],
	Acc extends SqlTypeShape | null = null,
> = Args extends readonly [infer H extends SqlTypeShape, ...infer T extends readonly SqlTypeShape[]]
	? H["type"] extends "null"
		? FirstValue<C, T, Acc>
		: FirstValue<C, T, Acc extends SqlTypeShape ? WiderNumeric<C["numericOrder"], Acc, H, C["numericChoices"]> : H>
	: Acc extends SqlTypeShape
		? Acc
		: { type: "null"; arg: null; nullable: true }

/** `sum` per argument type, from the dialect's `sum` table (SQLite: integer over integers, else real; PGT-27). */
type SumType<C extends FunctionCatalogFacts, T extends string> = T extends keyof C["sum"]
	? C["sum"][T]
	: C["sum"]["else"]

/** PGT-27: `avg` over integers and numeric is numeric, over floats double precision. */
type AvgType<T extends string> = T extends "real" | "double precision"
	? "double precision"
	: T extends
				"vector" | "halfvec" | "sparsevec" // PGT-59: pgvector's `avg` keeps its type
		? T
		: "numeric"

type FirstArg<C extends FunctionCatalogFacts, Args extends readonly SqlTypeShape[]> = Args extends readonly [
	infer A extends SqlTypeShape,
	...unknown[],
]
	? A
	: Shape<C["anyType"]>

/**
 * The result-code table (FCAT-1, #343): one entry per code, the shape it gives for the resolved argument types `Args`
 * of a row of dialect `C`. A new code is a new entry here (or in the array or operator tables it extends), never a
 * branch of a shared conditional. An interface, not an object type: TypeScript instantiates only the entry a row reads.
 */
interface ResultCodes<C extends FunctionCatalogFacts, Args extends readonly SqlTypeShape[]>
	extends ArrayResultCodes<Args>, OperatorResultCodes<Args> {
	arg: NonNull<FirstArg<C, Args>>
	arg2: Args extends readonly [unknown, infer A extends SqlTypeShape, ...unknown[]] ? NonNull<A> : Shape<C["anyType"]>
	common: ChoiceShape<C, CommonType<C, Args>>
	"common-tail": ChoiceShape<C, CommonType<C, Tail<Args>>>
	"first-value": FirstValue<C, Args> extends infer F extends SqlTypeShape ? CoalesceJsonArgs<NonNull<F>, Args> : never // JSON-8
	"numeric-or-double": Shape<"numeric" extends Args[number]["type"] ? "numeric" : "double precision">
	sum: Shape<SumType<C, FirstArg<C, Args>["type"]> & string>
	avg: Shape<AvgType<FirstArg<C, Args>["type"]>>
	// #328 (PGT-29): numeric, but a float first argument is an error
	"numeric-cast-float": FirstArg<C, Args>["type"] extends "real" | "double precision"
		? FormatError<Errors["ROUND_TRUNC_NEEDS_NUMERIC"], []>
		: Shape<"numeric">
	"array-of-arg": SqlArray<FirstArg<C, Args>> // PGT-27 (PGT-Q14 B): elements as nullable as the argument
	"text[]": SqlArray<Shape<"text">>
	"ts-headline": TsHeadline<Args>
	"at-time-zone": Shape<AtTimeZoneType<Arg2Type<Args>>>
}

/** A row's result: a declared function's shape (FN-37), a code of {@link ResultCodes}, else a type name of the dialect. */
type ResultShape<
	C extends FunctionCatalogFacts,
	R extends string | SqlTypeShape,
	Args extends readonly SqlTypeShape[],
> = R extends SqlTypeShape
	? R // a declared function's result, already read (FN-37)
	: R extends keyof ResultCodes<C, Args>
		? ResultCodes<C, Args>[R]
		: Shape<R & string>

/** PGT-62: `ts_headline` gives the type of a `json` / `jsonb` document among its arguments, else text. */
type TsHeadline<Args extends readonly SqlTypeShape[]> = Args extends readonly [
	infer H extends SqlTypeShape,
	...infer T extends readonly SqlTypeShape[],
]
	? H["type"] extends "json" | "jsonb"
		? NonNull<H>
		: TsHeadline<T>
	: Shape<"text">

type Arg2Type<Args extends readonly SqlTypeShape[]> = Args extends readonly [
	unknown,
	infer A extends SqlTypeShape,
	...unknown[],
]
	? A["type"]
	: "null"

/**
 * #250: `x AT TIME ZONE z` per PostgreSQL: a timestamptz gives timestamp, a timestamp timestamptz, a time (with or
 * without zone) timetz; an untyped operand (a string, a parameter, NULL) is read as timestamptz, PostgreSQL's
 * preferred datetime type, so it gives timestamp.
 */
type AtTimeZoneType<T extends string> = T extends "timestamp" | "timestamp without time zone"
	? "timestamp with time zone"
	: T extends "time" | "time without time zone" | "time with time zone"
		? "time with time zone"
		: "timestamp"

/**
 * The result of a row of dialect `C` for resolved argument types (CORE-2 per the row). `Grouped`: an aggregate call
 * whose every group holds at least one input row (CORE-30: a qualifying GROUP BY, no FILTER, no OVER).
 */
export type CatalogRowResult<
	C extends FunctionCatalogFacts,
	Row,
	Args extends readonly SqlTypeShape[],
	Grouped extends boolean = false,
> = Row extends readonly [infer R extends string | SqlTypeShape, infer N extends string, ...unknown[]]
	? ResultShape<C, R, Args> extends infer S
		? S extends DbtyperErrorShape
			? S
			: S extends SqlTypeShape
				? IsResultNullable<N, Args, Grouped> extends true
					? Nullable<S>
					: S
				: never
		: never
	: never

type Shape<T extends string> = { type: T; arg: null; nullable: false }

/**
 * FN-19…FN-21: the result codes of the array functions, part of {@link ResultCodes}.
 * Each checks its argument types (the argument count is the row's arity) and gives its own error.
 */
interface ArrayResultCodes<Args extends readonly SqlTypeShape[]> {
	"array-length": Args extends readonly [infer S1 extends SqlTypeShape, SqlTypeShape]
		? S1["type"] extends "array" | "unknown"
			? Shape<"integer">
			: FormatError<Errors["ARRAY_LENGTH_EXPECTS_ARRAY_INTEGER"], []>
		: never
	"array-append": Args extends readonly [infer S1 extends SqlTypeShape, SqlTypeShape]
		? S1["type"] extends "array" | "unknown"
			? S1
			: FormatError<Errors["ARRAY_APPEND_EXPECTS_ARRAY_ELEMENT"], []>
		: never
	"array-prepend": Args extends readonly [SqlTypeShape, infer S2 extends SqlTypeShape]
		? S2["type"] extends "array" | "unknown"
			? S2
			: FormatError<Errors["ARRAY_PREPEND_EXPECTS_ELEMENT_ARRAY"], []>
		: never
	unnest: Args extends readonly [infer S1 extends SqlTypeShape]
		? S1 extends { type: "array"; arg: infer E extends SqlTypeShape }
			? E
			: S1["type"] extends "array" | "unknown"
				? Shape<"unknown">
				: FormatError<Errors["UNNEST_EXPECTS_AN_ARRAY"], []>
		: never
}

/**
 * CORE-2: the nullability names of the catalog rows (the `nulls` column, function-catalog.ts), one entry per name: is
 * the result nullable, given the resolved argument types `Args`. A name no entry lists (`args`) is nullable when any
 * argument is. A new name is a new entry here, not a change of the resolver (FCAT-1, #343).
 *
 * The two aggregate classes of CORE-30: `agg-rows` NULL only on no rows (`array_agg`, `json_agg`, …), non-null when
 * `Grouped` (an aggregate call whose every group holds at least one input row); `agg-values` NULL also when every
 * input is NULL (`sum`, `max`, `string_agg`, …), non-null when `Grouped` and no argument is nullable.
 *
 * An interface, not an object type: TypeScript instantiates only the entry a row reads.
 */
interface NullRules<Args extends readonly SqlTypeShape[], Grouped extends boolean> {
	"non-null": false
	"agg-rows": Grouped extends true ? false : true
	"agg-values": Grouped extends true ? AnyNullable<Args> : true
	null: true
	all: Args extends readonly [] ? false : AllNullable<Args>
	tail: AnyNullable<Tail<Args>>
	first: Args extends readonly [infer F extends SqlTypeShape, ...unknown[]] ? F["nullable"] : false
	lag: Args extends readonly [SqlTypeShape, SqlTypeShape, infer D extends SqlTypeShape]
		? D["nullable"] extends true
			? true
			: AnyNullable<Args>
		: true
}

/** CORE-2 for one row: whether the result of nullability name `N` is nullable for `Args` ({@link NullRules}). */
type IsResultNullable<
	N extends string,
	Args extends readonly SqlTypeShape[],
	Grouped extends boolean,
> = N extends keyof NullRules<Args, Grouped> ? NullRules<Args, Grouped>[N] : AnyNullable<Args>

/** All arguments but the first. */
type Tail<Args extends readonly SqlTypeShape[]> = Args extends readonly [
	unknown,
	...infer T extends readonly SqlTypeShape[],
]
	? T
	: readonly []

type AnyNullable<Args extends readonly SqlTypeShape[]> = Args extends readonly [
	infer H extends SqlTypeShape,
	...infer T extends readonly SqlTypeShape[],
]
	? H["nullable"] extends true
		? true
		: AnyNullable<T>
	: false

type AllNullable<Args extends readonly SqlTypeShape[]> = Args extends readonly [
	infer H extends SqlTypeShape,
	...infer T extends readonly SqlTypeShape[],
]
	? H["nullable"] extends true
		? AllNullable<T>
		: false
	: true
