import type { JsqlDatabaseShape, JsqlDataShape } from "../core/jsql-shapes.ts"
import type { SqliteRowidNames } from "../core/dialect-types.ts"
import type { DialectFact } from "../core/dialect.ts"
import type { SqlTypeShape } from "../core/sql-type-shape.ts"
import type { FoldAsciiCase } from "../lexer/sql-lexer-chars.ts"

/** One FROM/JOIN alias bound to a concrete table shape (columns as SQL type strings). */
export type ScopeEntry = {
	schema: string
	table: string
	columns: JsqlDataShape["columns"]
	/** CORE-9: columns merged away by `JOIN … USING` / `NATURAL JOIN`: hidden from unqualified lookup and `alias.*`. */
	hidden?: string
	/** JSON-6: the optional side of an outer join: the item as it was before its columns were made nullable; a whole-row reference to it is `| null`. */
	optional?: ScopeEntry
	/** A CTE or subquery: its output names where they differ from the keys (SQLite, {@link OutputRelation}). */
	spelled?: unknown
	/** A CTE or subquery: its output order (DML-20), which `*` follows. */
	order?: unknown
	/** SQLT-84, #430: a FROM table of a SQLite view that has an alias (parse-select-from.ts `ViewAliased`). */
	aliased?: true
	/** PGT-26: a data-modifying CTE without RETURNING: it has no columns and cannot be read (2200). */
	noReturning?: true
	/**
	 * CORE-9, #317: the merged columns of `JOIN … USING` / `NATURAL JOIN` whose left copy is this item: what an
	 * unqualified reference reads, while `alias.c` and `alias.*` read `columns` (SEL-18: the item's own nullability).
	 */
	using?: Record<string, SqlTypeShape>
}

/** CORE-9, #317: the merged USING columns of a scope entry (`{}` when none). */
export type UsingColumnsOf<E> = E extends { using: infer U extends Record<string, SqlTypeShape> } ? U : {}

/** The column `C` of the entry `E` as an unqualified reference reads it: the merged USING column, else its own. */
export type UnqualifiedColumn<E, C> = E extends { using: infer U }
	? C extends keyof U
		? U[C]
		: E extends { columns: infer Cols }
			? Cols[C & keyof Cols]
			: never
	: E extends { columns: infer Cols }
		? Cols[C & keyof Cols]
		: never

/** Union of the hidden column names of a scope entry (`never` when none). */
export type HiddenColumnsOf<E> = E extends { hidden: infer H extends string } ? H : never

/** SQLT-15: a rowid pseudo-column: selectable by name, never part of `*`. */
type RowidColumnShape<Key extends string> = { type: "integer"; arg: null; nullable: false; pseudo: true; rowidKey: Key }

/**
 * The columns a FROM item of this table exposes by name: its own, plus `rowid`, `oid` and `_rowid_` for a SQLite
 * table with a rowid, unless a real column has that name (SQLT-15).
 */
export type TableScopeColumns<Tbl extends JsqlDataShape> = Tbl extends { rowid_table: true }
	? Tbl extends { fts5: infer Name extends string }
		? Tbl["columns"] & { [N in SqliteRowidNames]: RowidColumnShape<N> } & Fts5HiddenColumns<Name>
		: Tbl["columns"] & {
				[N in SqliteRowidNames as N extends keyof Tbl["columns"] ? never : N]: RowidColumnShape<
					Tbl extends { rowid_alias: infer A extends string } ? A : N
				>
			}
	: Tbl["columns"]

/**
 * SQLT-58, SQLT-60: the hidden columns of an FTS5 table: `rank` (NULL without a MATCH) and the table-name column, which
 * is TEXT only where it may stand (an INSERT column list, src/parser/parse-insert-table.ts); MATCH and the auxiliary
 * functions read it by its `fts5Table` mark, every other reference is 1926 (src/parser/resolve-expression-ident.ts).
 * Neither is in `*` ({@link VisibleColumnsOf}). An FTS5 column cannot be named like them (1921), nor like a rowid.
 */
type Fts5HiddenColumns<Name extends string> = {
	[N in Name | "rank"]: N extends "rank"
		? { type: "real"; arg: null; nullable: true; pseudo: true }
		: { type: "text"; arg: null; nullable: true; pseudo: true; fts5Table: Name }
}

/**
 * SQLT-62: the columns an INSERT column list may name: the scope's, where for an FTS5 table the table-name column and
 * `rank` each take a string, so FTS5 commands (`insert into t(t) values ('rebuild')`) are accepted.
 */
export type InsertTargetColumns<Tbl extends JsqlDataShape> = Tbl extends { fts5: infer Name extends string }
	? Tbl["columns"] & { [N in SqliteRowidNames]: RowidColumnShape<N> } & {
			[N in Name | "rank"]: { type: "text"; arg: null; nullable: true; pseudo: true }
		}
	: TableScopeColumns<Tbl>

/** Columns of an entry as `alias.*` and a bare `*` expand them (CORE-9: merged join columns appear once). */
export type VisibleColumnsOf<E extends ScopeEntry> = [
	HiddenColumnsOf<E> | PseudoNamesIn<E["columns"], E["table"]>,
] extends [never]
	? E["columns"]
	: {
			[
				C in keyof E["columns"] as C extends HiddenColumnsOf<E> | PseudoNamesIn<E["columns"], E["table"]>
					? never
					: C
			]: E["columns"][C]
		}

/**
 * The pseudo-column names among `Cols`: the rowid names (SQLT-15) and an FTS5 table's `rank` and table-name column
 * `Table` (SQLT-58); `never` for any table without them: a cheap key test.
 */
type PseudoNamesIn<Cols, Table extends string> = {
	[N in Extract<keyof Cols, SqliteRowidNames | "rank" | Table>]: Cols[N] extends { pseudo: true } ? N : never
}[Extract<keyof Cols, SqliteRowidNames | "rank" | Table>]

/**
 * Map alias → scope entry (one lexical layer: merge scopes as parsing descends).
 * Use `Record<string, ScopeEntry>` (not a `readonly` index signature) so intersections like
 * `Record<"t1", E1> & Record<"t2", E2>` stay assignable and keep literal keys for `keyof`.
 */
export type ScopeMap = Record<string, ScopeEntry>

/**
 * Merge two scopes with proper shadowing: Inner scope shadows/hides Outer scope.
 * If both scopes have the same alias, Inner wins (standard lexical scoping).
 * #341: one flat object (not `Inner & Omit<Outer, keyof Inner>`): every reader of a scope starts with `keyof` or
 * `Scope[K]`, and an intersection with `Omit` recomputes both through all its layers; `Inner` itself when `Outer` is
 * empty (the outer scope of a top-level query).
 */
export type MergeScope<Inner extends ScopeMap, Outer extends ScopeMap> = [keyof Outer] extends [never]
	? Inner
	: {
			[K in keyof Inner | Exclude<keyof Outer, keyof Inner>]: K extends keyof Inner
				? Inner[K]
				: Outer[K & keyof Outer]
		}

/**
 * DML-21: the scope of `UPDATE … FROM` / `DELETE … USING` with its FROM items: a FROM item named like a CTE replaces
 * that CTE's definition (the definition is visible by name only, so `c.id` reads the FROM item `c`); the target and
 * the other entries keep precedence over the FROM items, as {@link MergeScope}.
 */
export type MergeFromItems<Scope extends ScopeMap, From extends ScopeMap> = MergeScope<
	{
		[K in keyof Scope as Scope[K]["schema"] extends "__cte__" ? (K extends keyof From ? never : K) : K]: Scope[K]
	},
	From
>

/** `MergeScope<Record<Alias, Entry>, Scope>` without the `Record` layer (#341): one FROM item added to a scope. */
export type WithScopeEntry<Alias extends string, Entry extends ScopeEntry, Scope extends ScopeMap> = [
	keyof Scope,
] extends [never]
	? { [K in Alias]: Entry }
	: { [K in Alias | Exclude<keyof Scope, Alias>]: K extends Alias ? Entry : Scope[K & keyof Scope] }

/** Scope entry of an enclosing query level; `outerDepth` is a tuple whose length is the nesting distance. */
type ScopeEntryOuterDepth<E> = E extends { outerDepth: infer D extends readonly 1[] } ? D : readonly []

/**
 * Mark every entry of `Outer` as belonging to one level further out (SEL-24), so unqualified column
 * lookup prefers the innermost level that has the column. Qualified lookups are unaffected.
 */
export type MarkOuterScope<Outer extends ScopeMap> = {
	[K in keyof Outer]: Outer[K] extends infer E extends ScopeEntry
		? EntryWith<E, { outerDepth: readonly [...ScopeEntryOuterDepth<E>, 1] }>
		: never
}

/**
 * The scope entry `E` with the fields of `F` set; every other field is kept as it is. #398: a rebuild that lists the
 * fields it knows drops the marks it does not (`optional`, JSON-6; `spelled`, SQLT-67; `order`, DML-20; `using`), so
 * every rebuild of an entry goes through this.
 */
export type EntryWith<E, F> = { [P in keyof E as P extends keyof F ? never : P]: E[P] } & F

/** Only the scope entries that are CTE definitions (DML-21: what the SELECT of `WITH … INSERT … SELECT` sees). */
export type CteDefsOnly<Scope extends ScopeMap> = {
	[K in keyof Scope as Scope[K]["schema"] extends "__cte__" ? K : never]: Scope[K]
}

/**
 * Drop scope entries that are CTE definitions (not FROM items): they are visible by name only. #341: the keys are
 * computed in the key position, not by an `as` clause: TypeScript does not cache `keyof` of a mapped type with an `as`
 * clause (#340), and the scope's readers take `keyof` of it many times.
 */
export type FromItemsOnly<Scope extends ScopeMap> = {
	[K in { [P in keyof Scope]: Scope[P]["schema"] extends "__cte__" ? never : P }[keyof Scope]]: Scope[K]
}

/**
 * SQLT-15: the result key of an unaliased `rowid`/`oid`/`_rowid_` read as `Parts` in `Scope`: the rowid alias column's
 * name when the table has one, else `Written`. A cheap name test first, so other columns cost nothing.
 */
export type RowidResultKey<Parts extends readonly string[], Scope extends ScopeMap, Written extends string> =
	Lowercase<Written> extends SqliteRowidNames
		? Parts extends readonly [...infer _Q, infer C extends string]
			? Parts extends readonly [infer T extends string, string]
				? RowidKeyIn<T extends keyof Scope ? Scope[T]["columns"] : never, Lowercase<C>, Written>
				: RowidKeyIn<Scope[keyof Scope]["columns"], Lowercase<C>, Written>
			: Written
		: Written

type RowidKeyIn<Cols, C extends string, Written extends string> = C extends keyof Cols
	? Cols[C] extends { pseudo: true; rowidKey: infer K extends string }
		? K extends C
			? Written
			: K
		: Written
	: Written

/**
 * The columns of a view, CTE or subquery made from the SELECT result `Res`, with its output order (DML-20) when the
 * result has one. Where names match case-insensitively (SQLite, fact `foldQuoted`) they are keyed by the folded name,
 * as a table's are, and the output names are kept as declared spellings (`spelled`, SQLT-67), so `select mixed from v`
 * finds `Mixed` and still returns `Mixed`.
 */
export type OutputRelation<Db extends JsqlDatabaseShape, Ret extends Record<string, SqlTypeShape>, Order> = DialectFact<
	Db,
	"lexer"
>["foldQuoted"] extends true
	? { columns: { [K in keyof Ret & string as FoldAsciiCase<K>]: Ret[K] } } & (Order extends readonly string[]
			? { order: FoldedNames<Order> }
			: {}) &
			({ [K in keyof Ret & string as FoldAsciiCase<K> extends K ? never : FoldAsciiCase<K>]: K } extends infer Sp
				? {} extends Sp
					? {}
					: { spelled: Sp }
				: never)
	: { columns: Ret } & (Order extends readonly string[] ? { order: Order } : {})

/** The SELECT result's output order, or `null`. */
export type OutputOrder<Res> = Res extends { order: infer O extends readonly string[] } ? O : null

/** Each name folded as a SQLite name ({@link FoldAsciiCase}). */
export type FoldedNames<Names extends readonly string[], Acc extends readonly string[] = []> = Names extends readonly [
	infer H extends string,
	...infer R extends readonly string[],
]
	? FoldedNames<R, [...Acc, FoldAsciiCase<H>]>
	: Acc

/** First scope entry whose bound table matches `schema.table` (`never`: none). */
export type ScopeEntryForQualifiedName<Scope extends ScopeMap, Sch extends string, Tab extends string> = {
	[K in keyof Scope]: Scope[K]["schema"] extends Sch ? (Scope[K]["table"] extends Tab ? Scope[K] : never) : never
}[keyof Scope]
