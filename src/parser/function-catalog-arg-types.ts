import type { SqlComparisonClass } from "../core/comparison-classes.ts"
import type { SqlTypeShape } from "../core/sql-type-shape.ts"
import type { Errors, FormatError } from "../dbtyper-error.ts"

/**
 * PGT-30, PGT-52 (#302), PGT-45 (#334): the argument types of a catalog row, its optional sixth column `args`
 * (function-catalog.ts), the one argument-type check of the resolver (FCAT-1, FCAT-8). Per position a key of
 * {@link ArgKinds} or `null` (not checked). A row without the column checks nothing, so the functions FN-Q5 B leaves
 * open (`lower(1)`) stay accepted.
 *
 * An argument fits its kind when its type is one of the kind's `types`, or its comparison class
 * (src/core/comparison-classes.ts) is one of the kind's `classes`. These always fit, so a check never rejects what the
 * engine may take: a NULL literal, a value of type `unknown`, `null` or `param-probe` (still being probed), and
 * - `strings`: an untyped string literal (PostgreSQL casts it), except in a number position;
 * - `params`: a parameter of any type (CORE-6 types it from the `params` column). The JSON kinds check a typed
 *   parameter by its type (PGT-Q23: no implicit cast between json and jsonb, so a text parameter is no jsonb).
 * The class kinds list "unknown" (a type the class table does not list: `regconfig`, `interval`, `json`, a cast to
 * one of them); the JSON kinds go by type name, since json and jsonb are both of class "unknown".
 * `error`: which registry entry a misfit is (3646, or 3651 that names the JSON type).
 */
type ArgKinds = {
	number: ClassKind<"numeric" | "unknown", false, "a number (bigint or numeric)">
	text: ClassKind<"text" | "unknown", true, "text">
	regconfig: ClassKind<"unknown", true, "a text search configuration (regconfig)">
	datetime: ClassKind<"datetime" | "unknown", true, "a date, time, timestamp or interval">
	"name-or-oid": ClassKind<"text" | "numeric" | "unknown", true, "a database name or oid">
	json: JsonKind<"json">
	jsonb: JsonKind<"jsonb">
	tsvector: TypeKind<"tsvector", "a tsvector">
	tsquery: TypeKind<"tsquery", "a tsquery">
	bit: TypeKind<"bit", "a bit string">
	char: ClassKind<"text" | "unknown", true, "a single character">
}

type ArgKindShape = {
	types: string
	classes: string
	strings: boolean
	params: boolean
	label: string
	error: "type" | "json"
}

type ClassKind<Classes extends string, Strings extends boolean, Label extends string> = {
	types: never
	classes: Classes
	strings: Strings
	params: true
	label: Label
	error: "type"
}

/** PGT-59, PGT-62: a value of exactly that type (a string literal and a parameter fit: PostgreSQL types them by position). */
type TypeKind<T extends string, Label extends string> = {
	types: T
	classes: never
	strings: true
	params: true
	label: Label
	error: "type"
}

type JsonKind<T extends string> = { types: T; classes: never; strings: true; params: false; label: T; error: "json" }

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
		? ArgFits<Args[I["length"]], Types[I["length"]], ArgKinds[K]> extends true
			? FirstArgTypeError<Kinds, Types, Args, Name, [...I, 0]>
			: ArgKindError<ArgKinds[K], Name, `${[...I, 0]["length"]}`, Types[I["length"]]["type"]>
		: FirstArgTypeError<Kinds, Types, Args, Name, [...I, 0]>

type ArgKindError<
	K extends ArgKindShape,
	Name extends string,
	Pos extends string,
	Got extends string,
> = K["error"] extends "json"
	? FormatError<Errors["FUNCTION_NEEDS_JSON_ARGUMENT"], [Lowercase<Name>, K["label"], Got]>
	: FormatError<Errors["FUNCTION_ARGUMENT_TYPE"], [Name, Pos, K["label"], Got]>

type ArgFits<Ast, T extends SqlTypeShape, K extends ArgKindShape> = Ast extends { kind: "sql_null" }
	? true
	: Ast extends { kind: "param" | "positional-param" }
		? K["params"] extends true
			? true
			: TypeFits<T, K>
		: Ast extends { kind: "string" }
			? K["strings"]
			: TypeFits<T, K>

type TypeFits<T extends SqlTypeShape, K extends ArgKindShape> = T["type"] extends
	K["types"] | "unknown" | "null" | "param-probe"
	? true
	: [K["classes"]] extends [never]
		? false
		: SqlComparisonClass<T["type"]> extends infer C
			? C extends K["classes"] // distributes over a union type's classes, as the check always did
				? true
				: false
			: never
