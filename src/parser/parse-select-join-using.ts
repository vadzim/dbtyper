import type { FormatError, Errors } from "../dbtyper-error.ts"
import type { SqlTypeShape } from "../core/sql-type-shape.ts"
import type { NarrowColumns } from "./narrow-not-null.ts"
import type { FromItemsOnly, ScopeEntry, ScopeMap, HiddenColumnsOf } from "./parser-scope.ts"

/** The scope rules of a join's kind and of `JOIN … USING` / `NATURAL JOIN` (CORE-9, SEL-18, CORE-25). */

export type JoinKind = "inner" | "left" | "right" | "full"

type NullableScopeEntry<E extends ScopeEntry> = {
	schema: E["schema"]
	table: E["table"]
	columns: {
		[C in keyof E["columns"]]: { type: E["columns"][C]["type"]; arg: E["columns"][C]["arg"]; nullable: true }
	}
	hidden?: HiddenColumnsOf<E>
	optional: E
}

/**
 * SEL-18: columns of the optional side of an outer join are nullable (right of LEFT, left of RIGHT, both of FULL).
 * The old side is the FROM items before the join: a CTE definition of the same name is no FROM item (#152).
 */
export type MarkJoinNullable<Kind extends JoinKind, Old extends ScopeMap, New extends ScopeMap> = Kind extends "inner"
	? New
	: {
			[K in keyof New]: K extends keyof FromItemsOnly<Old>
				? Kind extends "right" | "full"
					? NullableScopeEntry<New[K]>
					: New[K]
				: Kind extends "left" | "full"
					? NullableScopeEntry<New[K]>
					: New[K]
		}

type NewJoinKey<Old extends ScopeMap, Merged extends ScopeMap> = Exclude<keyof Merged, keyof Old>

/** Scope keys (FROM items of the left side) that expose `Col` as a visible column. */
type LeftKeysWithColumn<Old extends ScopeMap, Col extends string> = {
	[K in keyof FromItemsOnly<Old>]: Col extends keyof Old[K]["columns"]
		? Col extends HiddenColumnsOf<Old[K]>
			? never
			: K
		: never
}[keyof FromItemsOnly<Old>]

/** CORE-9: the columns the new join table shares by name with the visible columns of the left side. */
export type NaturalJoinColumns<Old extends ScopeMap, Merged extends ScopeMap> =
	NewJoinKey<Old, Merged> extends infer NK extends string
		? [NK] extends [never]
			? never
			: keyof Merged[NK]["columns"] extends infer C
				? C extends string
					? [LeftKeysWithColumn<Old, C>] extends [never]
						? never
						: C
					: never
				: never
		: never

/**
 * Nullability of a merged USING column (CORE-9, SEL-18): FULL is nullable only if both sides are; an inner join's is
 * never NULL (CORE-25: rows with NULL keys do not match).
 */
type UsingColumnNullable<Kind extends JoinKind, L extends SqlTypeShape, R extends SqlTypeShape> = Kind extends "inner"
	? false
	: Kind extends "right"
		? R["nullable"]
		: Kind extends "full"
			? L["nullable"] extends true
				? R["nullable"]
				: false
			: L["nullable"]

type FirstUsingColumnError<
	Old extends ScopeMap,
	NK extends string,
	Merged extends ScopeMap,
	Cols extends string,
> = Cols extends string
	? [LeftKeysWithColumn<Old, Cols>] extends [never]
		? Cols
		: Cols extends keyof Merged[NK]["columns"]
			? never
			: Cols
	: never

/**
 * The scope after `JOIN … USING (Cols)`: the left column carries the merged nullability, the right one is hidden; an
 * inner join also narrows the hidden right copy (`t2.c`, CORE-25).
 */
export type ApplyJoinUsing<Kind extends JoinKind, Old extends ScopeMap, Merged extends ScopeMap, Cols extends string> =
	NewJoinKey<Old, Merged> extends infer NK extends string
		? [NK] extends [never]
			? MarkJoinNullable<Kind, Old, Merged>
			: [FirstUsingColumnError<Old, NK, Merged, Cols>] extends [never]
				? MarkJoinNullable<Kind, Old, Merged> extends infer Marked extends ScopeMap
					? {
							[K in keyof Marked]: K extends NK
								? {
										schema: Marked[K]["schema"]
										table: Marked[K]["table"]
										columns: Kind extends "inner"
											? NarrowColumns<Marked[K]["columns"], Cols>
											: Marked[K]["columns"]
										hidden: Cols | HiddenColumnsOf<Marked[K]>
									}
								: {
										schema: Marked[K]["schema"]
										table: Marked[K]["table"]
										columns: {
											[C in keyof Marked[K]["columns"]]: C extends Cols
												? [LeftKeysWithColumn<Old, C>] extends [K]
													? {
															type: Marked[K]["columns"][C]["type"]
															arg: Marked[K]["columns"][C]["arg"]
															nullable: UsingColumnNullable<
																Kind,
																Old[K & keyof Old]["columns"][C],
																Merged[NK]["columns"][C & keyof Merged[NK]["columns"]]
															>
														}
													: Marked[K]["columns"][C]
												: Marked[K]["columns"][C]
										}
										hidden?: HiddenColumnsOf<Marked[K]>
									}
						}
					: never
				: FormatError<Errors["JOIN_USING_COLUMN_NOT_FOUND"], [FirstUsingColumnError<Old, NK, Merged, Cols>]>
		: never
