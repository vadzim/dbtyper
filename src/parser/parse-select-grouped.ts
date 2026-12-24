import type { WithoutPlaces } from "./ast-children.ts"
import type { FormatError, Errors, DbtyperErrorShape } from "../dbtyper-error.ts"
import type { ScalarExprAst, ScalarIdentParts } from "./parse-expression-ast.ts"
import type { DialectFact } from "../core/dialect.ts"
import type { RawSelectItem } from "./parse-select.ts"
import type { SelectGroupClauseMeta } from "./parse-select-group-by.ts"
import type { SelectItemsNeedGroupedProjRules } from "./parse-select-grouped-aggregate.ts"
import type { ExprValidInsideGroupedSelection } from "./parse-select-grouped-valid.ts"
import type { HasGroupingCall, ItemsWindowGroupingError, UngroupedGroupingError } from "./parse-select-grouping.ts"
import type { ScopeMap } from "./parser-scope.ts"
import type { JsqlDatabaseShape } from "../core/jsql-shapes.ts"
import type { JsqlDbGetTable, JsqlTablePrimaryKey } from "../core/jsql-utils.ts"
import type { ExpressionErrorAt } from "./expression-place.ts"

/** The column parts of the `col` keys, as a union (built once per key list: the alias is cached by its arguments). */
type GroupKeyColParts<Keys extends readonly ScalarExprAst[]> = Keys[number] extends infer K
	? K extends { kind: "col"; parts: infer Q extends ScalarIdentParts }
		? Q
		: never
	: never

/**
 * Is the column `Parts` one of the `col` keys. A membership test in a union, not a walk over the keys per select item
 * (quadratic, #208); the walk matched in either direction, which only differs for a key made of several column parts
 * (SEL-27), and there the key is the union and the column is one of its members.
 */
export type GroupKeySetContainsColParts<Parts extends ScalarIdentParts, Keys extends readonly ScalarExprAst[]> = [
	Parts,
] extends [GroupKeyColParts<Keys>]
	? true
	: false

/** SEL-28: the expression of an item, `never` for a `*` or a parameter. */
type ItemExprAst<Item> = Item extends { kind: "expr"; ast: infer A extends ScalarExprAst } ? A : never

/**
 * SEL-28: output-column position of an expression select item (`1` is the first item), `never` otherwise. Walks the
 * items by index (splitting the tuple per step is quadratic, #208).
 */
type SelectItemAstAtPosition<
	Items extends readonly RawSelectItem[],
	Pos extends string,
	Before extends readonly 1[] = [],
> = Before["length"] extends Items["length"]
	? never
	: [...Before, 1]["length"] extends infer Counter extends number
		? `${Counter}` extends Pos
			? ItemExprAst<Items[Before["length"]]>
			: SelectItemAstAtPosition<Items, Pos, [...Before, 1]>
		: never

/** SEL-28: an integer-literal GROUP BY key stands for the select item at that position; any other key stays. */
type GroupKeyWithPositionResolved<K extends ScalarExprAst, Items extends readonly RawSelectItem[]> = K extends {
	kind: "number"
	raw: infer Raw extends string
}
	? SelectItemAstAtPosition<Items, Raw> extends infer A extends ScalarExprAst
		? [A] extends [never]
			? K
			: A
		: K
	: K

/** SEL-28: replace every integer-literal GROUP BY key by the select item at that position (index walk, #208). */
export type GroupKeysWithPositionsResolved<
	Keys extends readonly ScalarExprAst[],
	Items extends readonly RawSelectItem[],
	Before extends readonly 1[] = [],
	Acc extends readonly ScalarExprAst[] = [],
> = Before["length"] extends Keys["length"]
	? Acc
	: GroupKeysWithPositionsResolved<
			Keys,
			Items,
			[...Before, 1],
			[...Acc, GroupKeyWithPositionResolved<Keys[Before["length"]] & {}, Items>]
		>

/**
 * Is `Ast` one of the keys: a membership test in the union of the keys, not a walk over them per select item
 * (quadratic, #208). The keys are parsed trees, so a tree assignable to a key is that key; only the SEL-27 key (its
 * column parts a union) is wider, and a column of it is valid either way (`GroupKeySetContainsColParts`). The keys
 * are compared without the places of their names (#384: the key and the item are written at two places).
 */
export type AstEqualsGroupKey<Ast, Keys extends readonly ScalarExprAst[]> = [Ast] extends [WithoutPlaces<Keys[number]>]
	? true
	: false

/** `true` when the item is allowed next to the group keys, the error otherwise. */
type GroupedSelectItemOutcome<
	Db,
	Item,
	GroupKeys extends readonly ScalarExprAst[],
	Scope extends ScopeMap,
> = Item extends {
	kind: "expr"
	ast: infer Ast extends ScalarExprAst
}
	? Ast extends { kind: "qualified_table_star" | "alias_table_star" }
		? StarGroupedOutcome<StarColumnParts<Scope, Ast>, GroupKeys>
		: ExprValidInsideGroupedSelection<Db, Ast, GroupKeys, false> extends true
			? true
			: HasGroupingCall<Ast> extends true
				? ExpressionErrorAt<FormatError<Errors["GROUPING_ARGUMENT_NOT_GROUP_KEY"], []>, Ast> // PGT-52, SEL-50
				: ExpressionErrorAt<
						FormatError<
							Errors["GROUPED_SELECT_REQUIRES_COLUMN_TO_APPEAR_IN_GROUP_BY_OR_INSIDE_AN_AGGREGATE"],
							[""]
						>,
						Ast
					>
	: Item extends { kind: "star" }
		? StarGroupedOutcome<StarColumnParts<Scope, Item>, GroupKeys> // SEL-46, SEL-27
		: Item extends { kind: "param" }
			? true
			: never

/** SEL-46, SEL-27: the columns a `*` or `t.*` stands for, as column parts `[alias, column]` (`never` when none). */
type StarColumnParts<Scope extends ScopeMap, Star> = {
	[A in keyof Scope & string]: Star extends { kind: "alias_table_star"; alias: infer Al extends string }
		? A extends Al
			? StarAliasParts<A, keyof Scope[A]["columns"] & string>
			: never
		: Star extends { kind: "qualified_table_star"; schema: infer Sc extends string; table: infer T extends string }
			? Scope[A]["schema"] extends Sc
				? Scope[A]["table"] extends T
					? StarAliasParts<A, keyof Scope[A]["columns"] & string>
					: never
				: never
			: StarAliasParts<A, keyof Scope[A]["columns"] & string>
}[keyof Scope & string]

/** One part `[alias, column]` per column (a tuple of a column union would not be a member of the key parts). */
type StarAliasParts<A extends string, C extends string> = C extends unknown ? readonly [A, C] : never

/** The star columns that are no group key: `[alias, column]` or a bare `column` as the key (`never` when all are keys). */
type StarUngroupedParts<Parts, GroupKeys extends readonly ScalarExprAst[]> = Parts extends readonly [
	string,
	infer C extends string,
]
	? GroupKeySetContainsColParts<Parts, GroupKeys> extends true
		? never
		: GroupKeySetContainsColParts<readonly [C], GroupKeys> extends true
			? never
			: Parts
	: never

/** A star next to a grouped select is fine only when each column it yields is a group key (a covered primary key counts). */
type StarGroupedOutcome<Parts, GroupKeys extends readonly ScalarExprAst[]> = [
	StarUngroupedParts<Parts, GroupKeys>,
] extends [never]
	? true
	: FormatError<Errors["GROUPED_SELECT_REQUIRES_COLUMN_TO_APPEAR_IN_GROUP_BY_OR_INSIDE_AN_AGGREGATE"], [""]>

/** Walks the items by index and hands each to a helper (splitting the tuple per step is quadratic, #208). */
type ValidateGroupedSelectItemsAgainstKeys<
	Db,
	Items extends readonly RawSelectItem[],
	GroupKeys extends readonly ScalarExprAst[],
	Scope extends ScopeMap,
	Before extends readonly 1[] = [],
> = Before["length"] extends Items["length"]
	? true
	: GroupedSelectItemOutcome<Db, Items[Before["length"]], GroupKeys, Scope> extends infer R
		? [R] extends [never]
			? never
			: R extends true
				? ValidateGroupedSelectItemsAgainstKeys<Db, Items, GroupKeys, Scope, [...Before, 1]>
				: R
		: never

/**
 * The GROUP BY keys as the select-list rule reads them: positions resolved, a covered primary key added. `PkKeys`:
 * the keys a primary key may be covered by (SEL-50, #410: only those in every grouping set, as PostgreSQL's
 * functional-dependency check reads them; under `rollup (u.id)` the rows of `()` hold NULL for `u.name` too).
 */
export type GroupKeysForCheck<
	Db,
	Items extends readonly RawSelectItem[],
	Scope extends ScopeMap,
	Keys extends readonly ScalarExprAst[],
	PkKeys extends readonly ScalarExprAst[] = Keys,
> =
	GroupKeysWithPositionsResolved<Keys, Items> extends infer K extends readonly ScalarExprAst[]
		? WithPkGroupedColumns<Db, Scope, K, GroupKeysWithPositionsResolved<PkKeys, Items>>
		: never

/** SEL-50: the keys of a GROUP BY that are in every grouping set (all of them without a grouping-set form). */
type KeysInEverySet<Meta extends SelectGroupClauseMeta> = Meta extends {
	grouping_sets: { nullable: infer N extends readonly ScalarExprAst[] }
}
	? KeysOutside<Meta["group_key_asts"], N[number]>
	: Meta["group_key_asts"]

/** The keys of `Keys` that are not one of `Drop`, in order (a tuple: the position walk reads its length). */
type KeysOutside<
	Keys extends readonly ScalarExprAst[],
	Drop,
	Acc extends readonly ScalarExprAst[] = [],
> = Keys extends readonly [infer H extends ScalarExprAst, ...infer T extends readonly ScalarExprAst[]]
	? KeysOutside<T, Drop, [H] extends [Drop] ? Acc : [...Acc, H]>
	: Acc

type GroupedProjRulesOutcome<
	Db,
	Items extends readonly RawSelectItem[],
	Meta extends SelectGroupClauseMeta,
	Scope extends ScopeMap,
> =
	GroupedProjKeys<Db, Items, Meta, Scope> extends infer Keys extends readonly ScalarExprAst[]
		? ValidateGroupedSelectItemsAgainstKeys<Db, Items, Keys, Scope>
		: true // SQLT-67: SQLite allows bare columns next to an aggregate; or the list is not grouped

/**
 * The error of the select list against the GROUP BY rules, `true` when it is fine. PGT-52: a `grouping` call in the list
 * of a SELECT without GROUP BY is 3419 first (`Grouping`: the text of the select names the word).
 */
export type GroupedProjValidationOutcome<
	Db,
	Items extends readonly RawSelectItem[],
	Meta extends SelectGroupClauseMeta,
	Scope extends ScopeMap,
	Grouping extends boolean,
> = Grouping extends true
	? UngroupedGroupingError<Items, Meta> extends infer E extends DbtyperErrorShape
		? E
		: ItemsWindowGroupingError<Db, Items, Scope, readonly [Items, Meta["group_key_asts"]]> extends infer W extends
					DbtyperErrorShape
			? W // PGT-52, #302: `grouping` in an OVER clause of a grouped SELECT
			: GroupedProjRulesOutcome<Db, Items, Meta, Scope>
	: GroupedProjRulesOutcome<Db, Items, Meta, Scope>

/**
 * SEL-36: the GROUP BY keys a grouped SELECT list is checked against (`GroupedProjValidationOutcome`), or `null`
 * where no grouped rules apply (SQLite, or a list that is not grouped).
 */
export type GroupedProjKeys<
	Db,
	Items extends readonly RawSelectItem[],
	Meta extends SelectGroupClauseMeta,
	Scope extends ScopeMap,
> =
	DialectFact<Db, "groupByRule"> extends false
		? null
		: SelectItemsNeedGroupedProjRules<Db, Meta, Items> extends true
			? GroupKeysForCheck<Db, Items, Scope, Meta["group_key_asts"], KeysInEverySet<Meta>>
			: null

/**
 * SEL-36: the FROM items of a grouped SELECT cut to their grouped columns: a column is grouped when `alias.col` or
 * `col` is a GROUP BY key (`GroupKeySetContainsColParts`, which also covers the SEL-27 primary-key key). A
 * subquery of the list parsed in this scope fails on any other column of this level.
 */
export type GroupedColumnsOnly<From extends ScopeMap, Keys extends readonly ScalarExprAst[]> = {
	[A in keyof From]: A extends string
		? {
				schema: From[A]["schema"]
				table: From[A]["table"]
				columns: {
					[
						C in keyof From[A]["columns"] as C extends string
							? GroupKeySetContainsColParts<readonly [A, C], Keys> extends true
								? C
								: GroupKeySetContainsColParts<readonly [C], Keys> extends true
									? C
									: never
							: never
					]: From[A]["columns"][C]
				}
			} & (From[A] extends { hidden: infer H } ? { hidden: H } : {})
		: From[A]
}

/**
 * SEL-27 (PostgreSQL): when every column of a FROM table's PRIMARY KEY is a GROUP BY key, each column of that table
 * is grouped too (it depends on the key). `Keys` gets one more key whose parts are every such column, qualified by
 * the alias and bare (and the whole row `u` / `u.*`, JSON-6); a scope without such a table adds nothing.
 */
type WithPkGroupedColumns<
	Db,
	Scope extends ScopeMap,
	Keys extends readonly ScalarExprAst[],
	PkKeys extends readonly ScalarExprAst[],
> =
	PkGroupedAliases<Db, Scope, PkKeys> extends infer A extends keyof Scope & string
		? [A] extends [never]
			? Keys
			: [
					...Keys,
					{
						kind: "col"
						parts: A extends unknown
							? | readonly [A, keyof Scope[A]["columns"] & string]
								| readonly [keyof Scope[A]["columns"] & string]
								| readonly [A] // JSON-6: the whole row `to_json(u)`
							: never
					},
					{ kind: "alias_table_star"; alias: A }, // JSON-6: `to_json(u.*)`
				]
		: Keys

/** The aliases of `Scope` whose table has a PRIMARY KEY made only of GROUP BY keys (`never` when none). */
type PkGroupedAliases<Db, Scope extends ScopeMap, Keys extends readonly ScalarExprAst[]> = {
	[A in keyof Scope & string]: Db extends JsqlDatabaseShape
		? JsqlTablePrimaryKey<JsqlDbGetTable<Db, Scope[A]["schema"], Scope[A]["table"]>> extends {
				columns: infer C extends string
			}
			? [Exclude<C, KeyColumnsOf<A, Scope[A]["columns"], Keys[number]>>] extends [never]
				? A
				: never
			: never
		: never
}[keyof Scope & string]

/** The columns of alias `A` that are GROUP BY keys: `A.c`, or a bare `c` of a column `A` has. */
type KeyColumnsOf<A extends string, Cols, K> = K extends { kind: "col"; parts: infer P }
	? P extends readonly [A, infer C extends string]
		? C
		: P extends readonly [infer C extends string]
			? C & keyof Cols
			: never
	: never
