import type { DbtyperErrorShape, Errors, FormatError } from "../dbtyper-error.ts"
import type { FunctionCatalogFacts } from "../core/dialect-statement-facts.ts"
import type { CoalesceJsonArgs } from "../core/json-shape-union.ts"
import type { Nullable, SqlArray, SqlTypeShape, NonNull } from "../core/sql-type-shape.ts"
import type { OperatorResult } from "./function-catalog-operators.ts"
import type { FirstInOrder, WiderNumeric } from "./common-numeric-type.ts"

/**
 * The result of a catalog row: the result codes of the row grammar (see function-catalog.ts) and the nullability
 * names, one grammar for every dialect; the dialect only picks the widening and `sum` rules.
 */

/**
 * The common type of two argument types: equal types stay, two numeric types give the wider one (the dialect's
 * `numericOrder`), other unlike types the first one or the dialect's "any type" (`unlikeTypes`).
 */
type Common2<C extends FunctionCatalogFacts, A extends string, B extends string> = A extends B
	? A
	: [A | B] extends [C["numericOrder"][number]]
		? FirstInOrder<C["numericOrder"], A | B>
		: C["unlikeTypes"] extends "any"
			? C["anyType"]
			: A

/** Common type of argument types: null literals are ignored; the dialect's widening decides the rest. */
type CommonType<
	C extends FunctionCatalogFacts,
	Args extends readonly SqlTypeShape[],
	Acc extends string = never,
> = Args extends readonly [infer H extends SqlTypeShape, ...infer T extends readonly SqlTypeShape[]]
	? H["type"] extends "null"
		? CommonType<C, T, Acc>
		: [Acc] extends [never]
			? CommonType<C, T, H["type"]>
			: CommonType<C, T, Common2<C, Acc, H["type"]>>
	: [Acc] extends [never]
		? "null"
		: Acc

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
		: FirstValue<C, T, Acc extends SqlTypeShape ? WiderNumeric<C["numericOrder"], Acc, H> : H>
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

type ResultShape<
	C extends FunctionCatalogFacts,
	R extends string | SqlTypeShape,
	Args extends readonly SqlTypeShape[],
> = R extends SqlTypeShape
	? R // a declared function's result, already read (FN-37)
	: R extends string
		? R extends "arg"
			? NonNull<FirstArg<C, Args>>
			: R extends "arg2"
				? Args extends readonly [unknown, infer A extends SqlTypeShape, ...unknown[]]
					? NonNull<A>
					: Shape<C["anyType"]>
				: R extends "common"
					? Shape<CommonType<C, Args>>
					: R extends "common-tail"
						? Shape<CommonType<C, Tail<Args>>>
						: R extends "first-value"
							? FirstValue<C, Args> extends infer F extends SqlTypeShape
								? CoalesceJsonArgs<NonNull<F>, Args> // JSON-8
								: never
							: R extends "numeric-or-double"
								? Shape<"numeric" extends Args[number]["type"] ? "numeric" : "double precision">
								: R extends "sum"
									? Shape<SumType<C, FirstArg<C, Args>["type"]> & string>
									: R extends "avg"
										? Shape<AvgType<FirstArg<C, Args>["type"]>>
										: R extends "numeric-cast-float" // #328 (PGT-29): numeric, but a float first argument is an error
											? FirstArg<C, Args>["type"] extends "real" | "double precision"
												? FormatError<Errors["ROUND_TRUNC_NEEDS_NUMERIC"], []>
												: Shape<"numeric">
											: R extends "array-of-arg" // PGT-27 (PGT-Q14 B): elements as nullable as the argument
												? SqlArray<FirstArg<C, Args>>
												: R extends "text[]"
													? SqlArray<Shape<"text">>
													: R extends "ts-headline"
														? TsHeadline<Args>
														: R extends "at-time-zone"
															? Shape<AtTimeZoneType<Arg2Type<Args>>>
															: R extends
																		| "array-length"
																		| "array-append"
																		| "array-prepend"
																		| "unnest"
																? PgArrayFunctionResult<R, Args>
																: R extends `op-${string}`
																	? OperatorResult<R, Args>
																	: Shape<R>
		: never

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

/**
 * CORE-2 for one row: is the result nullable, given the argument types. The two aggregate classes of CORE-30:
 * `agg-rows` NULL only on no rows (`array_agg`, `json_agg`, …), non-null when `Grouped`; `agg-values` NULL also when
 * every input is NULL (`sum`, `max`, `string_agg`, …), non-null when `Grouped` and no argument is nullable.
 */
type IsResultNullable<
	N extends string,
	Args extends readonly SqlTypeShape[],
	Grouped extends boolean,
> = N extends "non-null"
	? false
	: N extends "agg-rows"
		? Grouped extends true
			? false
			: true
		: N extends "agg-values"
			? Grouped extends true
				? AnyNullable<Args>
				: true
			: N extends "null"
				? true
				: N extends "all"
					? Args extends readonly []
						? false
						: AllNullable<Args>
					: N extends "tail"
						? AnyNullable<Tail<Args>>
						: N extends "first"
							? Args extends readonly [infer F extends SqlTypeShape, ...unknown[]]
								? F["nullable"]
								: false
							: N extends "lag"
								? Args extends readonly [SqlTypeShape, SqlTypeShape, infer D extends SqlTypeShape]
									? D["nullable"] extends true
										? true
										: AnyNullable<Args>
									: true
								: AnyNullable<Args>

/** FN-19…FN-21: the array functions check their argument types (the argument count is the row's arity). */
type PgArrayFunctionResult<R extends string, Args extends readonly SqlTypeShape[]> = R extends "array-length"
	? Args extends readonly [infer S1 extends SqlTypeShape, SqlTypeShape]
		? S1["type"] extends "array" | "unknown"
			? Shape<"integer">
			: FormatError<Errors["ARRAY_LENGTH_EXPECTS_ARRAY_INTEGER"], []>
		: never
	: R extends "array-append"
		? Args extends readonly [infer S1 extends SqlTypeShape, SqlTypeShape]
			? S1["type"] extends "array" | "unknown"
				? S1
				: FormatError<Errors["ARRAY_APPEND_EXPECTS_ARRAY_ELEMENT"], []>
			: never
		: R extends "array-prepend"
			? Args extends readonly [SqlTypeShape, infer S2 extends SqlTypeShape]
				? S2["type"] extends "array" | "unknown"
					? S2
					: FormatError<Errors["ARRAY_PREPEND_EXPECTS_ELEMENT_ARRAY"], []>
				: never
			: Args extends readonly [infer S1 extends SqlTypeShape]
				? S1 extends { type: "array"; arg: infer E extends SqlTypeShape }
					? E
					: S1["type"] extends "array" | "unknown"
						? Shape<"unknown">
						: FormatError<Errors["UNNEST_EXPECTS_AN_ARRAY"], []>
				: never
