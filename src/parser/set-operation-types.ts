import type { DbtyperErrorShape, Errors, FormatError } from "../dbtyper-error.ts"
import type { LastOf, ObjectOf } from "../core/type-utils.ts"
import type { Nullable, SqlTypeOf, SqlTypeShape } from "../core/sql-type-shape.ts"
import type { CommonTypeName } from "./common-numeric-type.ts"
import type { NoNumberFacts, NumberFacts } from "../core/dialect-lookup.ts"
import type { AffinityCommonType } from "../core/comparison-classes.ts"
import type { JsonArgUnion } from "../core/json-shape-union.ts"
import type { SameComparisonClass } from "./resolve-expression.ts"

/** Keys of a union as a tuple (declaration order in practice; best effort, the type system gives no guarantee). */
export type UnionToStringTuple<U extends string, Acc extends readonly string[] = []> = [U] extends [never]
	? Acc
	: LastOf<U> extends infer L extends string
		? UnionToStringTuple<Exclude<U, L>, [L, ...Acc]>
		: Acc

/** Output column names of a SELECT result in position order (`order` when the parser recorded it). */
type OutputOrder<Res> = Res extends { order: infer O extends readonly string[] }
	? O
	: Res extends { returning: infer R }
		? UnionToStringTuple<keyof R & string>
		: []

/**
 * CORE-21, CORE-8: the common type of two set-operation columns of one comparison class by the one common-type rule
 * ({@link CommonTypeName}: the dialect's `numericOrder` and `numericChoices`, #412 folded the second order table
 * this file kept): SQLite INTEGER with REAL is "integer or real", as the row holds whichever value the branch gave;
 * unlike types keep the left column's.
 */
type ChosenType<L extends SqlTypeShape, R extends SqlTypeShape, Numbers extends NumberFacts> =
	CommonTypeName<
		Numbers["numericOrder"],
		L["type"],
		R["type"],
		L["type"],
		Numbers["numericChoices"]
	> extends infer T extends string
		? T extends L["type"]
			? L
			: T extends R["type"]
				? R
				: SqlTypeOf<T, null, false>
		: never

/** The common type of two matching set-operation columns (CORE-8); nullable if either is. */
type CommonSqlType<
	L extends SqlTypeShape,
	R extends SqlTypeShape,
	Classes = {},
	Numbers extends NumberFacts = NoNumberFacts,
> = L["type"] extends "null"
	? R["type"] extends "null"
		? L
		: Nullable<R>
	: R["type"] extends "null"
		? Nullable<L>
		: (
					[AffinityCommonType<L, R, Classes>] extends [never]
						? ChosenType<L, R, Numbers>
						: AffinityCommonType<L, R, Classes>
			  ) extends infer W extends SqlTypeShape
			? {
					type: W["type"]
					arg: W["type"] extends "json" | "jsonb" ? JsonArgUnion<L, R> : W["arg"] // JSON-8: a union of the JSON shapes
					nullable: L["nullable"] extends true ? true : R["nullable"]
				}
			: never

/**
 * `LTypes` (#437): the left side's type at each position (`view_types`: a SQLite view's own select list may repeat a
 * name, SQLT-84), read in place of its type by name, and kept, merged, as the result's `view_types` (`VAcc`); `null`
 * elsewhere, where the names are unique.
 */
type MergeColumns<
	LNames extends readonly string[],
	RNames extends readonly string[],
	LRet extends Record<string, SqlTypeShape>,
	RRet extends Record<string, SqlTypeShape>,
	Op extends string,
	Classes,
	All extends boolean,
	Numbers extends NumberFacts,
	LTypes extends readonly SqlTypeShape[] | null,
	Acc extends Record<string, SqlTypeShape> = {},
	VAcc extends readonly SqlTypeShape[] = [],
> = LNames extends readonly [infer Ln extends string, ...infer LRest extends readonly string[]]
	? RNames extends readonly [infer Rn extends string, ...infer RRest extends readonly string[]]
		? (LTypes extends readonly SqlTypeShape[] ? LTypes[VAcc["length"]] : LRet[Ln]) extends infer LT extends
				SqlTypeShape
			? SameComparisonClass<LT, RRet[Rn], never, never, Classes> extends true
				? // JSON-8: `UNION`, `INTERSECT` and `EXCEPT` without `ALL` over a `json` column: PostgreSQL has no equality for json
					("json" extends LT["type"] | RRet[Rn]["type"] ? All : true) extends true
					? CommonSqlType<LT, RRet[Rn], Classes, Numbers> extends infer C extends SqlTypeShape
						? MergeColumns<
								LRest,
								RRest,
								LRet,
								RRet,
								Op,
								Classes,
								All,
								Numbers,
								LTypes,
								Ln extends keyof Acc ? Acc : Acc & Record<Ln, C>,
								LTypes extends null ? VAcc : [...VAcc, C]
							>
						: never
					: FormatError<
							Errors["SET_OPERATION_INCOMPATIBLE_TYPES"],
							[Op, `${Ln} (json has no equality operator, use UNION ALL or jsonb)`]
						>
				: FormatError<Errors["SET_OPERATION_INCOMPATIBLE_TYPES"], [Op, Ln]>
			: never
		: never
	: [{ [K in keyof Acc]: Acc[K] }, VAcc]

/**
 * CORE-8: result of `Left <Op> Right`: names from the left, common types, nullable when either side is.
 * `All`: written with `ALL` (JSON-8: `UNION` over a `json` column is 3409). `Op` is the keyword text for error messages (`UNION`, `INTERSECT`, `EXCEPT`). `Classes`: the dialect's
 * `comparisonClasses` fact (`ComparisonClassesOf<Db>`): SQLite NUMERIC with TEXT is `number | string` (#205).
 * `Numbers`: the dialect's `numericOrder` and `numericChoices` facts (CORE-21, `NumberFactsOf<Db>`).
 */
export type MergeSetOperation<
	Left extends { returning: Record<string, SqlTypeShape> },
	Right extends { returning: Record<string, SqlTypeShape> },
	Op extends string,
	Classes = {},
	All extends boolean = false,
	Numbers extends NumberFacts = NoNumberFacts,
> =
	OutputOrder<Left> extends infer LNames extends readonly string[]
		? OutputOrder<Right> extends infer RNames extends readonly string[]
			? LNames["length"] extends RNames["length"]
				? MergeColumns<
						LNames,
						RNames,
						Left["returning"],
						Right["returning"],
						Op,
						Classes,
						All,
						Numbers,
						Left extends { view_types: infer VT extends readonly SqlTypeShape[] } ? VT : null
					> extends infer M
					? M extends DbtyperErrorShape
						? M
						: M extends readonly [infer Ret extends Record<string, SqlTypeShape>, infer VT]
							? Left extends { view_types: readonly SqlTypeShape[] }
								? { kind: "select"; returning: Ret; order: LNames; view_types: VT }
								: { kind: "select"; returning: Ret; order: LNames }
							: never
					: never
				: FormatError<Errors["SET_OPERATION_COLUMN_COUNT_MISMATCH"], [Op]>
			: never
		: never

/**
 * CORE-11: the first output name that occurs twice, or `never`. Reads the names by index (splitting a tuple per step
 * costs one instantiation per element, #179 item 2).
 */
export type FirstDuplicateName<
	Names extends readonly string[],
	Seen extends string = never,
	Before extends readonly 1[] = [],
> = Before["length"] extends Names["length"]
	? never
	: Names[Before["length"]] extends Seen
		? Names[Before["length"]]
		: FirstDuplicateName<Names, Seen | Names[Before["length"]], [...Before, 1]>

/** CORE-12: `WITH name (a, b) AS (…)` renames the query's output columns by position. */
export type RenameOutputColumns<
	Res extends { returning: Record<string, SqlTypeShape> },
	Names extends readonly string[],
	CteName extends string = "",
> =
	OutputOrder<Res> extends infer Old extends readonly string[]
		? Old["length"] extends Names["length"]
			? Res extends { view_types: infer VT extends readonly SqlTypeShape[] }
				? // #441: a view's select list repeated a name, so each column takes its own type, by position
					{ kind: "select"; returning: TypesByPosition<Names, VT>; order: Names; view_types: VT }
				: { kind: "select"; returning: RenameByPosition<Old, Names, Res["returning"]>; order: Names }
			: FormatError<Errors["CTE_COLUMN_LIST_MISMATCH"], [CteName]>
		: never

/** #441: the column list's names `Names` with the types `VT` at their places (a name repeated on SQLite: their union, until JsqlViewSelectNamed names the repeats). */
type TypesByPosition<Names extends readonly string[], VT extends readonly SqlTypeShape[]> = {
	[I in keyof Names & `${number}`]: readonly [Names[I], VT[I & keyof VT]]
}[keyof Names & `${number}`] extends infer P extends readonly [string, SqlTypeShape]
	? ObjectOf<P>
	: never

type RenameByPosition<
	Old extends readonly string[],
	Names extends readonly string[],
	Ret extends Record<string, SqlTypeShape>,
	Acc extends Record<string, SqlTypeShape> = {},
> = Old extends readonly [infer O extends string, ...infer ORest extends readonly string[]]
	? Names extends readonly [infer N extends string, ...infer NRest extends readonly string[]]
		? RenameByPosition<ORest, NRest, Ret, Acc & Record<N, Ret[O]>>
		: never
	: { [K in keyof Acc]: Acc[K] }
