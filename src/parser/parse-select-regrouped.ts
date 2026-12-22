import type { JsqlDatabaseShape } from "../core/jsql-shapes.ts"
import type { ParserMonad } from "../lexer/parser-monad.ts"
import type { FormatError, Errors, DbtyperErrorShape, WithPlaceOf } from "../dbtyper-error.ts"
import type { ExpressionParamsShape, ScalarExprAst } from "./parse-expression-ast.ts"
import type { HiddenColumnsOf, MergeScope, ScopeMap } from "./parser-scope.ts"
import type { SelectGroupClauseMeta } from "./parse-select-group-by.ts"
import type { GroupedColumnsOnly, GroupedProjKeys } from "./parse-select-grouped.ts"
import type { ParseRawSelectList } from "./parse-select-list.ts"
import type { RawSelectItem } from "./parse-select.ts"
import type { ErrorLeadArgs } from "./error-message-args.ts"

/**
 * SEL-36: a correlated subquery of a grouped list reads only grouped columns of this level: the list is parsed again
 * with the ungrouped columns taken out. `[T, error | null]`, `T` (the stream after the clauses) handed back as it is,
 * since check-monad wants the list parse inside a reader of the stream; `null` when the list parses, or when there is
 * nothing to recheck: no correlated subquery, no grouping, or every column grouped (#372: then the second parse would
 * only repeat the first). Any error of that parse is 3403: the first parse of the same list passed, so the error
 * comes from a column taken out.
 */
export type SubqueryGroupedCheck<
	T extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Params extends ExpressionParamsShape,
	Sel extends { items: readonly RawSelectItem[]; relist: unknown },
	Meta extends SelectGroupClauseMeta,
	Scope extends ScopeMap,
> = Sel["relist"] extends {
	kept: infer Kept
	from: infer From extends ScopeMap
	outer: infer Outer extends ScopeMap
}
	? Kept extends [infer L extends ParserMonad]
		? GroupedProjKeys<Db, Sel["items"], Meta, Scope> extends infer Keys extends readonly ScalarExprAst[]
			? GroupedColumnsOnly<From, Keys> extends infer Grouped extends ScopeMap
				? UngroupedNames<From, Grouped> extends infer Names extends string
					? [Names] extends [never]
						? [T, null]
						: ShadowedByThisLevel<Outer, Names> extends infer Shadowed extends ScopeMap
							? ParseRawSelectList<L, Db, Params, MergeScope<Grouped, Shadowed>> extends [
									infer _Rl extends ParserMonad,
									infer Regrouped,
								]
								? Regrouped extends DbtyperErrorShape
									? [T, UngroupedInSubqueryError<Regrouped>]
									: [T, null]
								: never
							: never
					: never
				: never
			: [T, null]
		: [T, null]
	: [T, null]

/** The columns of this level's FROM items that a bare reference sees and that grouping took out. */
type UngroupedNames<From extends ScopeMap, Grouped extends ScopeMap> = {
	[A in keyof From]: Exclude<
		keyof From[A]["columns"] & string,
		(A extends keyof Grouped ? keyof Grouped[A]["columns"] : never) | HiddenColumnsOf<From[A]>
	>
}[keyof From]

/**
 * SEL-36 with SEL-24 (#372): a bare name binds at the nearest level that has it, so in the regrouped parse an
 * ungrouped column of this level still hides the enclosing levels' columns of that name (`hidden`, CORE-9: bare
 * lookup only); `alias.col` of an enclosing level stays readable. Without it `v` of an enclosing query would bind
 * where PostgreSQL reads the ungrouped `v` of this level.
 */
type ShadowedByThisLevel<Outer extends ScopeMap, Names extends string> = {
	[A in keyof Outer]: { [P in keyof Outer[A] as P extends "hidden" ? never : P]: Outer[A][P] } & {
		hidden: HiddenColumnsOf<Outer[A]> | Names
	}
}

/**
 * SEL-36: 3403 for a select-list subquery that reads an ungrouped column of this level, naming the column when the
 * error of the regrouped parse names it. An aggregate inside the subquery is the subquery's own, so it does not group
 * an outer column (SEL-Q7: PostgreSQL treats an aggregate of outer columns only as the outer query's; here it is 3403).
 */
type UngroupedInSubqueryError<E> = WithPlaceOf<
	E,
	FormatError<
		Errors["GROUPED_SELECT_REQUIRES_COLUMN_TO_APPEAR_IN_GROUP_BY_OR_INSIDE_AN_AGGREGATE"],
		[
			`: ${ErrorLeadArgs<E, Errors["UNKNOWN_QUALIFIED_COLUMN"]> extends [
				infer Q extends string,
				infer C extends string,
			]
				? `${Q}.${C} is`
				: ErrorLeadArgs<E, Errors["UNKNOWN_COLUMN"]> extends [infer C extends string, string]
					? `${C} is`
					: "a column of this query is"} read by a subquery in the SELECT list; an aggregate inside the subquery does not count, so add the column to GROUP BY or aggregate it outside the subquery`,
		]
	>
>
