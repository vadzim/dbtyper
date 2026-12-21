import type { FormatError, Errors } from "../dbtyper-error.ts"
import type { SqlTypeShape } from "../core/sql-type-shape.ts"
import type { NarrowColumns } from "./narrow-not-null.ts"
import type {
	FromItemsOnly,
	ScopeEntry,
	ScopeMap,
	HiddenColumnsOf,
	UnqualifiedColumn,
	UsingColumnsOf,
} from "./parser-scope.ts"

/** The scope rules of a join's kind and of `JOIN … USING` / `NATURAL JOIN` (CORE-9, SEL-18, CORE-25). */

export type JoinKind = "inner" | "left" | "right" | "full"

type NullableShape<T> = T extends { type: infer Ty extends string; arg: infer A }
	? { type: Ty; arg: A; nullable: true }
	: never

type AsShape<T> = T extends SqlTypeShape ? T : never

type NullableColumns<Cols> = { [C in keyof Cols]: NullableShape<Cols[C]> }

/**
 * A column with marks, nullable: a rowid or FTS5 hidden column (`pseudo`, not in `*`, SQLT-15, SQLT-58) and an FTS5
 * column (`fts5`, MATCH, SQLT-59) keep them on the optional side of an outer join.
 */
type MarkedNullable<Col> = { [K in keyof Col]: K extends "nullable" ? true : Col[K] }

export type NullableScopeEntry<E extends ScopeEntry> = {
	schema: E["schema"]
	table: E["table"]
	columns: {
		[C in keyof E["columns"]]: E["columns"][C] extends { pseudo: true } | { fts5: true }
			? MarkedNullable<E["columns"][C]>
			: { type: E["columns"][C]["type"]; arg: E["columns"][C]["arg"]; nullable: true }
	}
	hidden: HiddenColumnsOf<E>
	using: NullableColumns<UsingColumnsOf<E>>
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

/** The columns of `Cols` whose left copy is in the FROM item `K` (one FROM item per column). */
type LeftColumnsIn<Old extends ScopeMap, Cols extends string, K> = Cols extends string
	? [LeftKeysWithColumn<Old, Cols>] extends [K]
		? Cols
		: never
	: never

/**
 * The scope after `JOIN … USING (Cols)` (CORE-9, SEL-18): the left FROM item keeps its own column, which an outer join
 * marks like any other (`a.id`, `a.*`), and holds the merged column in `using` (the unqualified `id`); the right copy is
 * hidden. An inner join narrows both copies (CORE-25: rows with NULL keys do not match).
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
										columns: Kind extends "inner"
											? // CORE-25: the item's own copy only where it is the merged column (not after an earlier USING of it)
												NarrowColumns<
													Marked[K]["columns"],
													Exclude<
														LeftColumnsIn<Old, Cols, K>,
														keyof UsingColumnsOf<Old[K & keyof Old]>
													>
												>
											: Marked[K]["columns"]
										hidden: HiddenColumnsOf<Marked[K]>
										using: {
											[
												C in keyof UsingColumnsOf<Marked[K]> | LeftColumnsIn<Old, Cols, K>
											]: C extends LeftColumnsIn<Old, Cols, K>
												? {
														type: Marked[K]["columns"][C &
															keyof Marked[K]["columns"]]["type"]
														arg: Marked[K]["columns"][C & keyof Marked[K]["columns"]]["arg"]
														nullable: UsingColumnNullable<
															Kind,
															UnqualifiedColumn<Old[K & keyof Old], C> & SqlTypeShape,
															Merged[NK]["columns"][C & keyof Merged[NK]["columns"]]
														>
													}
												: AsShape<
														UsingColumnsOf<Marked[K]>[C & keyof UsingColumnsOf<Marked[K]>]
													>
										}
									}
						}
					: never
				: FormatError<Errors["JOIN_USING_COLUMN_NOT_FOUND"], [FirstUsingColumnError<Old, NK, Merged, Cols>]>
		: never
