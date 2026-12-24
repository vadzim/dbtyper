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
	EntryWith,
} from "./parser-scope.ts"
import type { ColumnUse } from "./parse-select-user-types.ts"
import type { ColumnMark, ThroughMark, UsingAnyMark, UsingMark } from "../core/jsql-view-reads.ts"
import type { EntryData } from "./parse-select-names.ts"

/** The scope rules of a join's kind and of `JOIN … USING` / `NATURAL JOIN` (CORE-9, SEL-18, CORE-25). */

export type JoinKind = "inner" | "left" | "right" | "full"

type AsShape<T> = T extends SqlTypeShape ? T : never

/**
 * A column with nullability `N`. A column with marks keeps them: a rowid or FTS5 hidden column (`pseudo`, not in `*`,
 * SQLT-15, SQLT-58) and an FTS5 column (`fts5`, MATCH, SQLT-59), on the optional side of an outer join and as a merged
 * USING column (#398); a plain column is rebuilt from its three parts (the cheap path).
 */
type WithNullable<Col, N extends boolean> = Col extends { pseudo: true } | { fts5: true }
	? { [K in keyof Col]: K extends "nullable" ? N : Col[K] }
	: Col extends { type: infer Ty extends string; arg: infer A }
		? { type: Ty; arg: A; nullable: N }
		: never

type NullableColumns<Cols> = { [C in keyof Cols]: WithNullable<Cols[C], true> }

/**
 * SEL-18, JSON-6: the optional side of an outer join: its columns nullable, the item before the first outer join that
 * made it optional kept as `optional` (a whole row of it is `| null` with the columns as declared); every other mark
 * of the entry is kept ({@link EntryWith}).
 */
export type NullableScopeEntry<E extends ScopeEntry> = E extends ScopeEntry // a deferred entry checks as a ScopeEntry
	? EntryWith<
			E,
			{
				columns: NullableColumns<E["columns"]>
				using: NullableColumns<UsingColumnsOf<E>>
				optional: E extends { optional: infer O } ? O : E
			}
		>
	: never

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

// #426: of the FROM items only: a SQLite view's FROM table also adds the hidden entry of the reads
type NewJoinKey<Old extends ScopeMap, Merged extends ScopeMap> = Exclude<keyof FromItemsOnly<Merged>, keyof Old>

/** Scope keys (FROM items of the left side) that expose `Col` as a visible column. */
type LeftKeysWithColumn<Old extends ScopeMap, Col extends string> = {
	[K in keyof FromItemsOnly<Old>]: Col extends keyof Old[K]["columns"]
		? Col extends HiddenColumnsOf<Old[K]>
			? never
			: IsPseudo<Old[K]["columns"][Col]> extends true
				? never
				: K
		: never
}[keyof FromItemsOnly<Old>]

/**
 * SQLT-15, SQLT-58 (#398): a pseudo-column (a rowid, an FTS5 table's `rank` or table-name column) is no column of the
 * table to USING or NATURAL JOIN: SQLite rejects `USING (rowid)` ("column not present in both tables") and a NATURAL
 * JOIN does not merge `rowid`.
 */
type IsPseudo<Col> = Col extends { pseudo: true } ? true : false

/** CORE-9: the columns the new join table shares by name with the visible columns of the left side. */
export type NaturalJoinColumns<Old extends ScopeMap, Merged extends ScopeMap> =
	NewJoinKey<Old, Merged> extends infer NK extends string
		? [NK] extends [never]
			? never
			: keyof Merged[NK]["columns"] extends infer C
				? C extends string
					? [LeftKeysWithColumn<Old, C>] extends [never]
						? never
						: IsPseudo<Merged[NK]["columns"][C]> extends true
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
			? IsPseudo<Merged[NK]["columns"][Cols]> extends true
				? Cols
				: never
			: Cols
	: never

/** The columns of `Cols` whose left copy is in the FROM item `K` (one FROM item per column). */
type LeftColumnsIn<Old extends ScopeMap, Cols extends string, K> = Cols extends string
	? [LeftKeysWithColumn<Old, Cols>] extends [K]
		? Cols
		: never
	: never

/**
 * A merged USING column: the left copy with nullability `N`. Of an inner or left join it is the left copy and keeps
 * its marks (#398: `d1 join d2 using (body) where body match 'a'`, SQLT-59); of a right or full join it is a coalesce
 * of both copies, an expression, so it has none (SQLite rejects MATCH on it).
 */
type MergedUsingColumn<Kind extends JoinKind, Col, N extends boolean> = Kind extends "inner" | "left"
	? WithNullable<Col, N>
	: Col extends { type: infer Ty extends string; arg: infer A }
		? { type: Ty; arg: A; nullable: N }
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
								? EntryWith<
										Marked[K],
										{
											columns: Kind extends "inner"
												? NarrowColumns<Marked[K]["columns"], Cols>
												: Marked[K]["columns"]
											hidden: Cols | HiddenColumnsOf<Marked[K]>
										}
									>
								: EntryWith<
										Marked[K],
										{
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
											using: {
												[
													C in keyof UsingColumnsOf<Marked[K]> | LeftColumnsIn<Old, Cols, K>
												]: C extends LeftColumnsIn<Old, Cols, K>
													? MergedUsingColumn<
															Kind,
															Marked[K]["columns"][C & keyof Marked[K]["columns"]],
															UsingColumnNullable<
																Kind,
																UnqualifiedColumn<Old[K & keyof Old], C> & SqlTypeShape,
																Merged[NK]["columns"][C & keyof Merged[NK]["columns"]]
															>
														>
													: AsShape<
															UsingColumnsOf<Marked[K]>[C &
																keyof UsingColumnsOf<Marked[K]>]
														>
											}
										}
									>
						}
					: never
				: FormatError<Errors["JOIN_USING_COLUMN_NOT_FOUND"], [FirstUsingColumnError<Old, NK, Merged, Cols>]>
		: never

/**
 * SQLT-86, #428: in a SQLite CREATE VIEW, the columns `JOIN … USING (Cols)` names, on both sides (a `ViewReads`, or
 * `null`). SQLite rejects a RENAME or DROP COLUMN of one ("cannot join using column a - column not present in both
 * tables"), so each is marked as a column the join names ({@link UsingMark}, #433: 3916 at RENAME COLUMN, 3913 at
 * DROP COLUMN). A NATURAL JOIN has none: SQLite joins on the columns the two sides share at each read.
 */
export type UsingReads<Db, Old extends ScopeMap, Merged extends ScopeMap, Cols extends string> = Db extends {
	pendingView: true
}
	? (
			Cols extends string
				? | UsingColumnUse<Db, Old[OnlyKey<LeftKeysWithColumn<Old, Cols>>], Cols>
					| UsingColumnUse<Db, Merged[NewJoinKey<Old, Merged>], Cols>
					| ([OnlyKey<LeftKeysWithColumn<Old, Cols>>] extends [never]
							? SharedUsingUses<Db, Old, LeftKeysWithColumn<Old, Cols>, Cols>
							: never)
				: never
		) extends infer U
		? [U] extends [never]
			? null
			: { viewTypes: U }
		: null
	: null

/**
 * The key `K` when it is the only one, else `never`. SQLite binds a USING column to the leftmost FROM item that has
 * it, and at each read again, so with two such items neither alone is marked ({@link SharedUsingUses}).
 */
type OnlyKey<K, All = K> = K extends unknown ? ([Exclude<All, K>] extends [never] ? K : never) : never

type UsingColumnUse<Db, E, Col extends string> =
	ColumnUse<Db, E, Col> extends infer M
		? M extends ColumnMark<infer R>
			? UsingMark<R>
			: M extends ThroughMark<infer T>
				? UsingMark<T> // through a view, CTE or subquery too: SQLite fails on the join first
				: M
		: never

/**
 * #432: the USING column `Col` of several left FROM items `Keys`: each table among them is marked with every other
 * ({@link UsingAnyMark}), so that a RENAME or DROP COLUMN of it fails once no other has the column (SQLite binds it to
 * the leftmost that has it at each read). An item that is a view, a CTE or a subquery may keep the column through any
 * change of its tables, so with one of those no item is marked (a false 3913 or 3916 would be worse than none).
 */
type SharedUsingUses<Db, Old extends ScopeMap, Keys extends keyof Old, Col extends string> =
	TableOf<Db, Old[Keys]> extends infer Tabs extends readonly [string, string, string]
		? [Exclude<Keys, TableKeys<Db, Old, Keys>>] extends [never]
			? SharedMarks<Tabs, Tabs, Col>
			: never
		: never

/** A mark per table of `T` and other table of `All`. */
type SharedMarks<T, All, Col extends string> = T extends readonly [infer Self extends string, string, string]
	? Exclude<All, T> extends infer Other
		? Other extends readonly [string, string, string]
			? UsingAnyMark<`${Self}.${Col}`, Other>
			: never
		: never
	: never

/** `[schema.table, schema, table]` of each scope entry of `E` that is a table. */
type TableOf<Db, E> = E extends { schema: infer S extends string; table: infer T extends string }
	? EntryData<Db, E> extends { kind: "table" }
		? readonly [`${S}.${T}`, S, T]
		: never
	: never

type TableKeys<Db, Old extends ScopeMap, Keys extends keyof Old> = Keys extends unknown
	? [TableOf<Db, Old[Keys]>] extends [never]
		? never
		: Keys
	: never
