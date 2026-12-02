import type { SqlComparisonClass } from "../core/comparison-classes.ts"
import type { SqlTypeShape } from "../core/sql-type-shape.ts"
import type { Errors, FormatError } from "../dbtyper-error.ts"

/**
 * PGT-30, PGT-52 (#302): the argument types of a catalog row, its optional sixth column `args` (function-catalog.ts).
 * Per position a key of {@link ArgKinds} or `null` (not checked). A row without the column checks nothing, so the
 * functions FN-Q5 B leaves open (`lower(1)`) stay accepted.
 *
 * An argument fits its kind when its comparison class (src/core/comparison-classes.ts) is one the kind allows. These
 * always fit, so a check never rejects what the engine may take: a NULL literal, a parameter (CORE-6 types it from the
 * `params` column), a value of class "unknown" (a type the class table does not list: `regconfig`, `interval`,
 * `json`, a cast to one of them), and an untyped string literal anywhere but a number position (PostgreSQL casts it).
 */
type ArgKinds = {
	number: { fits: "numeric"; label: "a number (bigint or numeric)" }
	text: { fits: "text"; label: "text" }
	regconfig: { fits: never; label: "a text search configuration (regconfig)" }
	datetime: { fits: "datetime"; label: "a date, time, timestamp or interval" }
	"name-or-oid": { fits: "text" | "numeric"; label: "a database name or oid" }
}

/** A key of {@link ArgKinds}: the kind of value one argument position takes. */
type ArgKind = keyof ArgKinds

/** The first argument of `Types` (the resolved arguments of `Name`; `Args` their ASTs) that does not fit the row. */
export type CatalogArgTypeError<
	Row,
	Types extends readonly SqlTypeShape[],
	Args extends readonly unknown[],
	Name extends string,
> = Row extends readonly [unknown, unknown, unknown, unknown, unknown, infer Kinds extends readonly unknown[]]
	? FirstArgTypeError<Kinds, Types, Args, Name>
	: null

type FirstArgTypeError<
	Kinds extends readonly unknown[],
	Types extends readonly SqlTypeShape[],
	Args extends readonly unknown[],
	Name extends string,
	I extends readonly unknown[] = [],
> = I["length"] extends Types["length"]
	? null
	: Kinds[I["length"]] extends infer K extends ArgKind
		? ArgFits<Args[I["length"]], Types[I["length"]], ArgKinds[K]["fits"]> extends true
			? FirstArgTypeError<Kinds, Types, Args, Name, [...I, 0]>
			: FormatError<
					Errors["FUNCTION_ARGUMENT_TYPE"],
					[Name, `${[...I, 0]["length"]}`, ArgKinds[K]["label"], Types[I["length"]]["type"]]
				>
		: FirstArgTypeError<Kinds, Types, Args, Name, [...I, 0]>

type ArgFits<Ast, T extends SqlTypeShape, Fits extends string> = Ast extends {
	kind: "param" | "positional-param" | "sql_null"
}
	? true
	: Ast extends { kind: "string" }
		? [Fits] extends [never]
			? true // regconfig: `'english'`
			: [Fits] extends ["numeric"]
				? false
				: true
		: SqlComparisonClass<T["type"]> extends infer C
			? C extends "unknown" | Fits
				? true
				: false
			: never
