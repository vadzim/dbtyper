import type { AsciiChar, Digit, FoldAsciiCase, IdentChar, Whitespace } from "../lexer/sql-lexer-chars.ts"
import type { ObjectOf, PropertyPair as Pair, ReplaceProp } from "./type-utils.ts"
import type { JsqlSelectStatementResult } from "./jsql-shapes.ts"
import type { DialectFact } from "./dialect.ts"
import type { SqlTypeShape } from "./sql-type-shape.ts"
import type { FirstDuplicateName } from "../parser/set-operation-types.ts"
import type { FoldedNames } from "../parser/parser-scope.ts"
import type { ViewColumn, ViewColumnOf, ViewColumns } from "./jsql-view-lineage.ts"

/**
 * SQLT-84, #408: the output names of a SQLite view after an ALTER, as SQLite derives them again from the view's
 * rewritten SQL. Each column has a base name (the `base` of its {@link ViewColumn}, else its spelling, else its key):
 * what its select item is called (the column name, or the expression text as written, SQLT-67). SQLite names the
 * columns in output order and gives a name already taken (case-insensitively) a `:n` suffix (`k`, `k:1`), so a RENAME
 * or an ADD can rename another column too, and a later change can give a column its base name back. A column keeps a
 * `base` only when its name is not its base name.
 */
export type ViewBase<V, K> = V extends { view_columns: infer VC extends ViewColumns }
	? K extends keyof VC
		? VC[K] extends { base: infer B extends string }
			? B
			: ViewSpelling<V, K>
		: ViewSpelling<V, K>
	: ViewSpelling<V, K>

type ViewSpelling<V, K> = V extends { spelled: infer S } ? (K extends keyof S ? S[K] : K) : K

/**
 * The view `V` after a change: `Moved` (`[key, new base name]`) are the columns whose base name changed (an added
 * column: under a key of its own, `O` is the order). When the view has no `:n` name and no moved name meets another
 * column's, only the moved keys change ({@link MovedView}); else the whole view is named again ({@link JsqlViewNamed}).
 * The common case stays a few edits: a long chain of ADD and RENAME over wide `*` views must stay cheap (#404).
 */
export type JsqlViewSettled<V, O extends readonly string[], Moved extends Pair> = V extends {
	columns: infer C
	view_columns: infer VC extends ViewColumns
}
	? HasBases<VC> extends true
		? JsqlViewNamed<V, BasesWith<V, O, ObjectOf<Moved>>>
		: [Extract<NewKeys<Moved>, Exclude<keyof C, Moved[0]>>] extends [never]
			? [Moved] extends [never]
				? V
				: MovedView<V, ObjectOf<Moved>, Moved[0]>
			: JsqlViewNamed<V, BasesWith<V, O, ObjectOf<Moved>>>
	: V

type NewKeys<Moved extends Pair> = Moved extends readonly [unknown, infer N extends string] ? FoldAsciiCase<N> : never

/** The base names of the keys `O` (`[key, base]`): `Base` for the keys it has, else the view's own. */
type BasesWith<V, O extends readonly string[], Base> = {
	[I in keyof O]: [O[I], O[I] extends keyof Base ? Base[O[I]] : ViewBase<V, O[I]>]
}[number]

/** `V` with the keys `MK` renamed to the folded names `M` gives them, and their spellings. #192: from pairs. */
type MovedView<V, M, MK> = V extends {
	columns: infer C
	order: infer O extends readonly string[]
	view_columns: infer VC extends ViewColumns
}
	? { [P in keyof V]-?: [P, V[P]] }[keyof V] extends infer Own extends Pair
		? ObjectOf<
				| Exclude<Own, readonly [NameFields, unknown]>
				| ["columns", Moved<C, M, MK>]
				| ["order", MovedNames<O, M, MK>]
				| ["view_columns", Moved<VC, M, MK>]
				| Field<"spelled", MovedSpelled<V, M, MK>>
			>
		: V
	: V

type Moved<Obj, M, MK> = {
	[P in keyof Obj]-?: [P extends MK ? FoldAsciiCase<M[P & keyof M] & string> : P, Obj[P]]
}[keyof Obj] extends infer E extends Pair
	? ObjectOf<E>
	: never

type MovedSpelled<V, M, MK> =
	| (V extends { spelled: infer S } ? { [P in keyof S]-?: P extends MK ? never : [P, S[P]] }[keyof S] : never)
	| SpelledPairs<{ [P in keyof M]-?: [P, M[P]] }[keyof M]>

/** Tail-recursive (#192). */
type MovedNames<O extends readonly string[], M, MK, Acc extends readonly string[] = []> = O extends readonly [
	infer H extends string,
	...infer R extends readonly string[],
]
	? MovedNames<R, M, MK, [...Acc, H extends MK ? FoldAsciiCase<M[H & keyof M] & string> : H]>
	: Acc

/** The fields of a view {@link JsqlViewNamed} builds again. */
type NameFields = "columns" | "order" | "view_columns" | "spelled"

/**
 * The view `V` (its `order` may hold new keys) named from `Bases` (`[key, base name]` per key of `order`): the keys of
 * `columns` and `view_columns` become the folded names, `spelled` and each column's `base` are built again. #192:
 * from pairs.
 */
type JsqlViewNamed<V, Bases extends Pair> = V extends {
	columns: infer C
	order: infer O extends readonly string[]
	view_columns: infer VC extends ViewColumns
}
	? Deduped<O, ObjectOf<Bases>> extends [infer Names extends Pair, infer Order extends readonly string[]]
		? { [P in keyof V]-?: [P, V[P]] }[keyof V] extends infer Own extends Pair
			? ObjectOf<
					| Exclude<Own, readonly [NameFields, unknown]>
					| ["columns", ObjectOf<Rekeyed<Names, C>>]
					| ["order", Order]
					| ["view_columns", ObjectOf<Rebased<Names, VC, ObjectOf<Bases>>>]
					| Field<"spelled", SpelledPairs<Names>>
				>
			: V
		: V
	: V

type Field<K extends string, E extends Pair> = [E] extends [never] ? never : [K, ObjectOf<E>]

/** The entries of `Obj` under the new keys (`Names`: `[old key, new name]`). */
type Rekeyed<Names extends Pair, Obj> = Names extends readonly [infer K, infer N extends string]
	? K extends keyof Obj
		? [FoldAsciiCase<N>, Obj[K]]
		: never
	: never

type SpelledPairs<Names extends Pair> = Names extends readonly [unknown, infer N extends string]
	? FoldAsciiCase<N> extends N
		? never
		: [FoldAsciiCase<N>, N]
	: never

/** The view columns under the new keys, each with its base name `B[key]` (`null` when that is its new name). */
type Rebased<Names extends Pair, VC, B> = Names extends readonly [infer K, infer N extends string]
	? K extends keyof VC
		? VC[K] extends ViewColumn<infer R, infer F, unknown>
			? [FoldAsciiCase<N>, ViewColumnOf<R, F, K extends keyof B ? (B[K] extends N ? null : B[K]) : null>]
			: never
		: never
	: never

/**
 * The names of the keys `O` in order (`[key, name]` pairs) and the new order (folded names). SQLite (`sqlite3ColumnsFromExprList`)
 * strips a `:digits` suffix from a taken name and tries `:1`, `:2`, …; after the fourth try it takes a random number,
 * which no type can say, so the count goes on here. Tail-recursive (#192).
 */
type Deduped<
	O extends readonly string[],
	B,
	Taken extends string = never,
	Names extends Pair = never,
	Order extends readonly string[] = [],
> = O extends readonly [infer K extends string, ...infer R extends readonly string[]]
	? Unique<(K extends keyof B ? B[K] : K) & string, Taken> extends infer N extends string
		? Deduped<R, B, Taken | FoldAsciiCase<N>, Names | [K, N], [...Order, FoldAsciiCase<N>]>
		: never
	: [Names, Order]

/**
 * #415: the names SQLite gives a new view's output names `O` (as written): one already taken, case-insensitively, gets
 * `:n` (`select a, c as A` is `a, A:1`), as after an ALTER. `[names, bases]`: the names in order, and `[folded name,
 * base]` of each that is not its base. Tail-recursive (#192).
 */
type JsqlViewNewNames<
	O extends readonly string[],
	Taken extends string = never,
	Acc extends readonly string[] = [],
	Bases extends Pair = never,
> = O extends readonly [infer K extends string, ...infer R extends readonly string[]]
	? Unique<K, Taken> extends infer N extends string
		? JsqlViewNewNames<
				R,
				Taken | FoldAsciiCase<N>,
				[...Acc, N],
				N extends K ? Bases : Bases | [FoldAsciiCase<N>, K]
			>
		: never
	: [Acc, Bases]

/**
 * #415: SQLite names a view's columns as it names them after an ALTER: an output name that
 * meets an earlier one case-insensitively (`select a, c as A`) gets `:1`, so neither column is lost when the view's
 * columns are keyed by their folded names; `view_bases` keeps the names as written for the columns' `base`.
 */
export type JsqlViewSelectNamed<Db, Sel extends JsqlSelectStatementResult> =
	DialectFact<Db, "viewsFollowTables"> extends true
		? Sel extends { order: infer O extends readonly string[] }
			? [FirstDuplicateName<FoldedNames<O>>] extends [never]
				? Sel
				: JsqlViewNewNames<O> extends [infer N extends readonly string[], infer B extends Pair]
					? {
							[I in keyof O & `${number}`]: [N[I & keyof N], Sel["returning"][O[I]]]
						}[keyof O & `${number}`] extends infer Ret extends readonly [string, SqlTypeShape]
						? ReplaceProp<
								ReplaceProp<ReplaceProp<Sel, "returning", ObjectOf<Ret>>, "order", N>,
								"view_bases",
								ObjectOf<B>
							> extends infer S2 extends JsqlSelectStatementResult
							? S2
							: Sel
						: Sel
					: Sel
			: Sel
		: Sel

type Unique<N extends string, Taken extends string> = FoldAsciiCase<N> extends Taken ? Numbered<Stem<N>, Taken> : N

type Numbered<S extends string, Taken extends string, I extends readonly 1[] = [1]> =
	FoldAsciiCase<`${S}:${I["length"]}`> extends Taken ? Numbered<S, Taken, [...I, 1]> : `${S}:${I["length"]}`

/** `N` without a final `:digits`. */
type Stem<N extends string, Head extends string = ""> = N extends `${infer A}:${infer R}`
	? R extends `${string}:${string}`
		? Stem<R, `${Head}${A}:`>
		: AllDigits<R> extends true
			? `${Head}${A}`
			: `${Head}${N}`
	: `${Head}${N}`

type AllDigits<S extends string> = S extends `${Digit}${infer R}` ? (R extends "" ? true : AllDigits<R>) : false

/**
 * SQLT-84, #408: an expression's text (its name, SQLT-67) as SQLite rewrites it. `column`: RENAME COLUMN of `old`
 * (folded) to `out`: each reference to it, unqualified or qualified (by `qual` only, when another table the expression
 * reads has a column of that name too); a quoted reference, or a quoted new name, is written `"new"`. `table`: RENAME
 * TO of the table `old` to `out`: each qualifier `old.` is written `"out".`. Words before `(` (functions), string
 * literals and other names stay. Runs only when the folded text holds `old` (one test otherwise).
 */
type TextRule =
	| { kind: "column"; old: string; out: string; quoted: boolean; qual: string }
	| { kind: "table"; old: string; out: string }

export type RewrittenText<Text extends string, R extends TextRule> =
	FoldAsciiCase<Text> extends `${string}${R["old"]}${string}` ? Scan<Text, R> : Text

/** `Last`: the folded word just read (a qualifier when `.` follows); `Q`: the qualifier of the next word. */
type Scan<
	S extends string,
	R extends TextRule,
	Acc extends string = "",
	Last = false,
	Q = false,
> = S extends `${infer C}${infer Rest}`
	? C extends "'"
		? Rest extends `${infer Body}'${infer After}`
			? Scan<After, R, `${Acc}'${Body}'`>
			: `${Acc}${S}`
		: C extends '"' | "`"
			? Rest extends `${infer Body}${C}${infer After}`
				? Name<Body, `${C}${Body}${C}`, true, After, R, Acc, Q, Last>
				: `${Acc}${S}`
			: C extends "["
				? Rest extends `${infer Body}]${infer After}`
					? Name<Body, `[${Body}]`, true, After, R, Acc, Q, Last>
					: `${Acc}${S}`
				: C extends Digit
					? Word<Rest, C, R, Acc, Q, true, Last>
					: C extends IdentChar
						? Word<Rest, C, R, Acc, Q, false, Last>
						: C extends AsciiChar
							? C extends "/" | "-"
								? Rest extends `${C extends "/" ? "*" : "-"}${string}`
									? Comment<S, R, Acc, Last, Q>
									: Scan<Rest, R, `${Acc}${C}`>
								: C extends "."
									? Scan<Rest, R, `${Acc}.`, false, Last>
									: C extends Whitespace
										? Scan<Rest, R, `${Acc}${C}`, Last, Q>
										: Scan<Rest, R, `${Acc}${C}`>
							: Word<Rest, C, R, Acc, Q, false, Last>
	: Acc

type Word<
	S extends string,
	W extends string,
	R extends TextRule,
	Acc extends string,
	Q,
	Num extends boolean,
	Last,
> = S extends `${infer C}${infer Rest}`
	? C extends IdentChar
		? Word<Rest, `${W}${C}`, R, Acc, Q, Num, Last>
		: C extends AsciiChar
			? Num extends true
				? Scan<S, R, `${Acc}${W}`>
				: Name<W, W, false, S, R, Acc, Q, Last>
			: Word<Rest, `${W}${C}`, R, Acc, Q, Num, Last>
	: Num extends true
		? `${Acc}${W}`
		: Name<W, W, false, "", R, Acc, Q, Last>

/** A comment, copied as it is (SQLite does not rewrite names in it). */
type Comment<
	S extends string,
	R extends TextRule,
	Acc extends string,
	Last,
	Q,
> = S extends `/*${infer Body}*/${infer After}`
	? Scan<After, R, `${Acc}/*${Body}*/`, Last, Q>
	: S extends `--${infer Body}\n${infer After}`
		? Scan<After, R, `${Acc}--${Body}\n`, Last, Q>
		: `${Acc}${S}`

/** A name `N` (written `Orig`) followed by `After`; `Last`: the folded word before it. */
type Name<
	N extends string,
	Orig extends string,
	Quoted extends boolean,
	After extends string,
	R extends TextRule,
	Acc extends string,
	Q,
	Last,
> = Scan<
	After,
	R,
	`${Acc}${FoldAsciiCase<N> extends R["old"] ? NewName<Orig, Quoted, Next<After>, R, Q, Last> : Orig}`,
	FoldAsciiCase<N>
>

/** #421: RENAME TO rewrites the table of a subquery's FROM or JOIN too (`(select a from t)` → `(select a from "t2")`). */
type NewName<Orig extends string, Quoted extends boolean, Next, R extends TextRule, Q, Last> = R extends {
	kind: "column"
	out: infer Out extends string
}
	? Next extends "(" | "."
		? Orig
		: [Q] extends [false] | [R["qual"]]
			? [Quoted, R["quoted"]] extends [false, false]
				? Out
				: `"${Out}"`
			: Orig
	: Next extends "."
		? `"${R["out"]}"`
		: Last extends "from" | "join"
			? `"${R["out"]}"`
			: Orig

/** The first character after the spaces. */
type Next<S extends string> = S extends `${infer C}${infer Rest}` ? (C extends Whitespace ? Next<Rest> : C) : ""

/** Whether a column of the view columns `VC` has a base name other than its name (the view has a `:n` name). */
export type HasBases<VC extends ViewColumns> = [Extract<VC[keyof VC]["base"], string>] extends [never] ? false : true
