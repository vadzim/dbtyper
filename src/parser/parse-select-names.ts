import type { JsqlDatabaseShape } from "../core/jsql-shapes.ts"
import type { ScalarExprAst, ScalarIdentParts } from "./parse-expression-ast.ts"
import type { ScopeEntry, ScopeEntryForQualifiedName, ScopeMap, VisibleColumnsOf } from "./parser-scope.ts"
import type { SqlTypeShape } from "../core/sql-type-shape.ts"
import type { UnionToStringTuple } from "./set-operation-types.ts"
import type { JsqlColumnResultKey, JsqlDbGetData } from "../core/jsql-utils.ts"
import type { DialectFact } from "../core/dialect.ts"
import type { ItemAs, RawSelectItem } from "./parse-select.ts"
import type { ScopeEntryOfSingle } from "./parse-select-returning.ts"
import type { OutNameFromExprAst } from "./parse-select-resolve.ts"

/**
 * The database the result keys are looked up in: only where names match case-insensitively (SQLite, fact `foldQuoted`)
 * can a key differ from the name in the scope, so elsewhere it is `null` and the name helpers below stay shared between
 * statements (they are keyed by their type arguments). `*` order (#150) is the exception: it reads the database always.
 */
export type KeyDb<Db extends JsqlDatabaseShape> = DialectFact<Db, "lexer">["foldQuoted"] extends true ? Db : null

/** {@link KeyDb}, or the database when the list has an `alias.*`, whose names come in the table's order (#150). */
export type NamesDb<Db extends JsqlDatabaseShape, Items extends readonly RawSelectItem[]> = [
	| Extract<Items[number], { kind: "expr"; ast: { kind: "qualified_table_star" | "alias_table_star" } }>
	| Extract<Items[number], { kind: "star" }>,
] extends [never]
	? KeyDb<Db>
	: Db

/**
 * What a scope entry reads: the table or view, or for a CTE or subquery the entry itself, which carries its output
 * order and SQLite spellings (`OutputRelation`). `null` for a table when `Db` is `null` ({@link KeyDb}).
 */
export type EntryData<Db, E> = E extends { schema: "__subquery__" | "__cte__" }
	? E
	: Db extends JsqlDatabaseShape
		? E extends { schema: infer S extends string; table: infer T extends string }
			? JsqlDbGetData<Db, S, T>
			: null
		: null

/**
 * `Names` that are keys of `Keys`, in order. Tail-recursive (#408: the nested form made `create view v as select *
 * from t` TS2589 from about 40 columns of `t`, its depth added to the statement parser's).
 */
export type NamesIn<
	Names extends readonly string[],
	Keys,
	Acc extends readonly string[] = [],
> = Names extends readonly [infer H extends string, ...infer R extends readonly string[]]
	? NamesIn<R, Keys, H extends Keys ? [...Acc, H] : Acc>
	: Acc

/**
 * The columns `*` / `alias.*` give: the visible columns, keyed by their declared spelling where the table has one
 * (SQLite, SQLT-67, #151: the drivers return the declared name).
 */
export type StarColumns<Db, E extends ScopeEntry> =
	EntryData<Db, E> extends { spelled: infer Sp }
		? VisibleColumnsOf<E> extends infer V extends Record<string, SqlTypeShape>
			? { [K in keyof V as K extends keyof Sp ? Sp[K] & string : K]: V[K] } extends infer R extends Record<
					string,
					SqlTypeShape
				>
				? R
				: never
			: never
		: VisibleColumnsOf<E>

/**
 * Output column names of `*` in position order (CORE-8 matches set-operation arms by position, CORE-11): the declared
 * order of the table or view (#150), or the output order of a CTE or subquery (DML-20); without one (a FROM function),
 * the keys are taken in the order TypeScript lists them.
 */
export type StarNames<Db, E extends ScopeEntry> =
	EntryData<Db, E> extends infer Data
		? Data extends { order: infer O extends readonly string[] }
			? string[] extends O
				? UnionToStringTuple<keyof StarColumns<Db, E> & string>
				: ResultKeysOf<Data, NamesIn<O, keyof VisibleColumnsOf<E>>>
			: UnionToStringTuple<keyof StarColumns<Db, E> & string>
		: never

type ResultKeysOf<Data, Names extends readonly string[], Acc extends readonly string[] = []> = Names extends readonly [
	infer H extends string,
	...infer R extends readonly string[],
]
	? ResultKeysOf<Data, R, [...Acc, JsqlColumnResultKey<Data, H>]>
	: Acc

/**
 * SQLT-67, #151: the result key of a plain column reference where names match case-insensitively (SQLite, fact
 * `foldQuoted`): the declared spelling of the column it reads, else its (lower-case) key. Other dialects: `Key`.
 */
export type ColumnRefKey<
	Db,
	Scope extends ScopeMap,
	P extends ScalarIdentParts,
	Key extends string,
> = Db extends JsqlDatabaseShape
	? DialectFact<Db, "lexer">["foldQuoted"] extends true
		? JsqlColumnResultKey<EntryData<Db, ColumnRefEntry<Scope, P, Key>>, Key>
		: Key
	: Key

/** The scope entry a column reference reads (the innermost level first for a bare name). */
export type ColumnRefEntry<
	Scope extends ScopeMap,
	P extends ScalarIdentParts,
	Key extends string,
> = P extends readonly [infer Sch extends string, infer Tab extends string, string]
	? ScopeEntryForQualifiedName<Scope, Sch, Tab>
	: P extends readonly [infer T extends string, string]
		? T extends keyof Scope
			? Scope[T]
			: never
		: {
					[K in keyof Scope]: Key extends keyof Scope[K]["columns"]
						? Scope[K] extends { outerDepth: readonly [1, ...1[]] }
							? never
							: Scope[K]
						: never
			  }[keyof Scope] extends infer Inner
			? [Inner] extends [never]
				? { [K in keyof Scope]: Key extends keyof Scope[K]["columns"] ? Scope[K] : never }[keyof Scope]
				: Inner
			: never

/** A list of one item (an unaliased expression is then named `?column?`). */
export type IsSingleItem<Items extends readonly RawSelectItem[]> = Items extends readonly [RawSelectItem] ? true : false

/** `INSERT … SELECT` (#166): the SELECT list needs no output names. */
export type IsPositionalSelect<Db> = Db extends { positionalSelect: true } ? true : false

/** The synthetic output name of an unnamed expression of a positional SELECT: unique by the number of items before it. */
export type PositionalName<Positional extends boolean, Before extends readonly 1[]> = Positional extends true
	? `__col${Before["length"]}`
	: never

/**
 * #294: in a positional SELECT, an output name an earlier item already has (two unaliased `unnest(…)`, `a.name` and
 * `b.name`) becomes the item's positional name, so each item keeps its own type for the position match.
 */
export type UniqueOutName<O extends string, Taken, Positional extends boolean, Before extends readonly 1[]> = [
	Positional,
] extends [true]
	? O extends Taken
		? PositionalName<true, Before>
		: O
	: O

/**
 * The output names of a select list, in order. The loop counts the items with `Before` and reads `Items[Before["length"]]`
 * instead of splitting the tuple, and hands each item to a helper alias as a type argument (#179 item 2): splitting a
 * tuple costs one instantiation per element, a conditional type that infers from an item inside the loop costs a few
 * hundred more per item and step, so a list of N items was quadratic (3.76M instantiations at 320 items).
 */
export type SelectItemNames<
	Items extends readonly RawSelectItem[],
	Scope extends ScopeMap,
	Single extends boolean = IsSingleItem<Items>,
	Acc extends readonly string[] = [],
	Positional extends boolean = false,
	Db = null,
	Before extends readonly 1[] = [],
	FromScope extends ScopeMap = Scope,
> = ItemNames<Items[Before["length"]], Items, Scope, Single, Acc, Positional, Db, Before, FromScope>

/**
 * The names of the item `H` (item `Before["length"]`) after `Acc`, then the rest of the list; the names end at an item
 * that gives no name. One alias per item: TypeScript allows 1,000 tail-recursive alias steps (LIM-1, #464).
 */
type ItemNames<
	H,
	Items extends readonly RawSelectItem[],
	Scope extends ScopeMap,
	Single extends boolean,
	Acc extends readonly string[],
	Positional extends boolean,
	Db,
	Before extends readonly 1[],
	FromScope extends ScopeMap,
> = Before["length"] extends Items["length"]
	? Acc
	: H extends { kind: "param"; param: infer P extends string; as?: infer As }
		? ItemNames<
				Items[[...Before, 1]["length"]],
				Items,
				Scope,
				Single,
				[...Acc, As extends string ? As : P],
				Positional,
				Db,
				[...Before, 1],
				FromScope
			>
		: H extends { kind: "star" }
			? // SEL-46: a bare `*` adds the names of the single FROM item at its place
				ScopeEntryOfSingle<FromScope> extends infer E extends ScopeEntry
				? StarNames<Db, E> extends infer T extends readonly string[]
					? ItemNames<
							Items[[...Before, 1]["length"]],
							Items,
							Scope,
							Single,
							[...Acc, ...T],
							Positional,
							Db,
							[...Before, 1],
							FromScope
						>
					: Acc
				: Acc
			: H extends { kind: "expr"; ast: infer Ast extends ScalarExprAst }
				? Ast extends {
						kind: "qualified_table_star"
						schema: infer Sch extends string
						table: infer Tab extends string
					}
					? ScopeEntryForQualifiedName<Scope, Sch, Tab> extends infer E extends ScopeEntry
						? StarNames<Db, E> extends infer T extends readonly string[]
							? ItemNames<
									Items[[...Before, 1]["length"]],
									Items,
									Scope,
									Single,
									[...Acc, ...T],
									Positional,
									Db,
									[...Before, 1],
									FromScope
								>
							: Acc
						: Acc
					: Ast extends { kind: "alias_table_star"; alias: infer Al extends string }
						? Al extends keyof Scope
							? StarNames<Db, Scope[Al]> extends infer T extends readonly string[]
								? ItemNames<
										Items[[...Before, 1]["length"]],
										Items,
										Scope,
										Single,
										[...Acc, ...T],
										Positional,
										Db,
										[...Before, 1],
										FromScope
									>
								: Acc
							: Acc
						: OutNameFromExprAst<
									Ast,
									ItemAs<H>,
									Single,
									Scope,
									PositionalName<Positional, Before>,
									Db
							  > extends infer O extends string
							? Positional extends true
								? ItemNames<
										Items[[...Before, 1]["length"]],
										Items,
										Scope,
										Single,
										[...Acc, UniqueOutName<O, Acc[number], true, Before>],
										Positional,
										Db,
										[...Before, 1],
										FromScope
									>
								: ItemNames<
										Items[[...Before, 1]["length"]],
										Items,
										Scope,
										Single,
										[...Acc, O],
										Positional,
										Db,
										[...Before, 1],
										FromScope
									>
							: Acc
				: Acc

/**
 * CORE-7: in a positional SELECT, the output names of the bare parameter items, named (`:a`) or positional (`$1`, `?`) (`param_items`), so `INSERT … SELECT :a`
 * can give the parameter the target column's type; `{}` when there are none.
 */
export type ParamItemNames<Items extends readonly RawSelectItem[], Names extends readonly string[]> = {
	[
		K in keyof Items & `${number}` as Items[K] extends
			{ kind: "param" } | { kind: "expr"; ast: { kind: "positional-param" } }
			? K extends keyof Names
				? Names[K]
				: never
			: never
	]: true
} extends infer M
	? [keyof M] extends [never]
		? {}
		: { param_items: M }
	: never

/** The column name of a reference `c`, `t.c` or `s.t.c`. */
export type LastPart<P extends ScalarIdentParts> = P extends readonly [...unknown[], infer L extends string] ? L : never
