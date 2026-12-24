import type { Digit, FoldAsciiCase } from "../lexer/sql-lexer-chars.ts"
import type { ObjectOf, PropertyPair as Pair } from "./type-utils.ts"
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
		? JsqlViewNamed<V, BasesWith<V, ViewFullOrder<V, O>, ObjectOf<Moved>>>
		: [Extract<NewKeys<Moved>, Exclude<keyof C, Moved[0]>>] extends [never]
			? [Moved] extends [never]
				? V
				: MovedView<V, ObjectOf<Moved>, Moved[0]>
			: JsqlViewNamed<V, BasesWith<V, O, ObjectOf<Moved>>>
	: V

/**
 * #425: the keys of the view `V` (shown: `O`) in output order with the columns SQLite left out (`order_all`, kept
 * only while one is left out). A change that keeps `order` but not `order_all` in step (a key of `order` missing
 * there) gives `O`: those columns are then lost, as before #425, never misplaced.
 */
export type ViewFullOrder<V, O extends readonly string[]> = V extends {
	order_all: infer A extends readonly string[]
	view_columns: infer VC
}
	? [Exclude<O[number], A[number]>] extends [never]
		? KeysIn<A, keyof VC>
		: O
	: O

/** The keys of `O` in `Keys`. Tail-recursive (#192). */
type KeysIn<O extends readonly string[], Keys, Acc extends readonly string[] = []> = O extends readonly [
	infer H extends string,
	...infer R extends readonly string[],
]
	? KeysIn<R, Keys, H extends Keys ? [...Acc, H] : Acc>
	: Acc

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
type NameFields = "columns" | "order" | "view_columns" | "spelled" | "left_out" | "order_all"

/**
 * The view `V` (its `order` may hold new keys) named from `Bases` (`[key, base name]` per key of its full order): the
 * keys of `columns` and `view_columns` become the folded names, `spelled` and each column's `base` are built again.
 * A column SQLite numbers at random is left out of `columns` and `order`; #425: it stays in `view_columns` under a
 * {@link LeftOutKey}, its type in `left_out` and its place in `order_all`, so a later change that frees its name
 * brings it back as SQLite names it then. #192: from pairs.
 */
type JsqlViewNamed<V, Bases extends Pair> = V extends {
	columns: infer C
	order: infer O extends readonly string[]
	view_columns: infer VC extends ViewColumns
}
	? Deduped<ViewFullOrder<V, O>, ObjectOf<Bases>> extends [
			infer Names extends Pair,
			infer Order extends readonly string[],
			infer Out extends Pair,
			infer All extends readonly string[],
		]
		? { [P in keyof V]-?: [P, V[P]] }[keyof V] extends infer Own extends Pair
			? (V extends { left_out: infer H } ? H : {}) extends infer H
				? ObjectOf<
						| Exclude<Own, readonly [NameFields, unknown]>
						| ["columns", ObjectOf<Rekeyed<Names, C, H>>]
						| ["order", Order]
						| ["view_columns", ObjectOf<Rebased<Names | Out, VC, ObjectOf<Bases>>>]
						| Field<"spelled", SpelledPairs<Names>>
						| Field<"left_out", Rekeyed<Out, C, H>>
						| ([Out] extends [never] ? never : ["order_all", All])
					>
				: V
			: V
		: V
	: V

/**
 * The key a column added (ADD COLUMN, jsql-view-follow.ts) or re-expanded (a source created again,
 * jsql-view-reexpand.ts) has until the view is named again (no column key holds a NUL).
 */
export type PendingKey<Col extends string> = `\u0000${Col}`

/** #425: the key of a column SQLite left out, by its place `I` in the view's full order (no column key holds a SOH). */
export type LeftOutKey<I extends number> = `\u0001${I}`

type Field<K extends string, E extends Pair> = [E] extends [never] ? never : [K, ObjectOf<E>]

/** The entries of `Obj` (else of `Alt`, the types of the left-out columns) under the new keys (`Names`: `[old key, new name]`). */
type Rekeyed<Names extends Pair, Obj, Alt> = Names extends readonly [infer K, infer N extends string]
	? K extends keyof Obj
		? [FoldAsciiCase<N>, Obj[K]]
		: K extends keyof Alt
			? [FoldAsciiCase<N>, Alt[K]]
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
 * The names of the keys `O` in order (`[key, name]` pairs), the new order (folded names), the columns left out
 * (`[key, LeftOutKey]`) and the full order. SQLite (`sqlite3ColumnsFromExprList`) strips a `:digits` suffix from a
 * taken name and tries `:1` to `:4`; then it takes a random number, which no type can say, so that column is left out
 * (SQLT-84, #423) until a later change frees a name for it (#425). Tail-recursive (#192).
 */
type Deduped<
	O extends readonly string[],
	B,
	Taken extends string = never,
	Names extends Pair = never,
	Order extends readonly string[] = [],
	Out extends Pair = never,
	All extends readonly string[] = [],
> = O extends readonly [infer K extends string, ...infer R extends readonly string[]]
	? Unique<(K extends keyof B ? B[K] : K) & string, Taken> extends infer N extends string
		? [N] extends [never]
			? Deduped<
					R,
					B,
					Taken,
					Names,
					Order,
					Out | [K, LeftOutKey<All["length"]>],
					[...All, LeftOutKey<All["length"]>]
				>
			: Deduped<
					R,
					B,
					Taken | FoldAsciiCase<N>,
					Names | [K, N],
					[...Order, FoldAsciiCase<N>],
					Out,
					[...All, FoldAsciiCase<N>]
				>
		: never
	: [Names, Order, Out, All]

/** `N`, or the `:n` name SQLite gives it when it is taken (`never`: a random number). */
export type Unique<N extends string, Taken extends string> =
	FoldAsciiCase<N> extends Taken ? Numbered<Stem<N>, Taken> : N

/** `never` after `:4`: SQLite's random number. */
type Numbered<S extends string, Taken extends string, I extends readonly 1[] = [1]> = I["length"] extends 5
	? never
	: FoldAsciiCase<`${S}:${I["length"]}`> extends Taken
		? Numbered<S, Taken, [...I, 1]>
		: `${S}:${I["length"]}`

/** `N` without a final `:digits`. */
type Stem<N extends string, Head extends string = ""> = N extends `${infer A}:${infer R}`
	? R extends `${string}:${string}`
		? Stem<R, `${Head}${A}:`>
		: AllDigits<R> extends true
			? `${Head}${A}`
			: `${Head}${N}`
	: `${Head}${N}`

/** Whether `S` is digits only; `""` too: SQLite strips a bare final `:` (`a:` taken gives `a:1`, #424). */
type AllDigits<S extends string> = S extends "" ? true : S extends `${Digit}${infer R}` ? AllDigits<R> : false

/** Whether a column of the view columns `VC` has a base name other than its name (the view has a `:n` name). */
export type HasBases<VC extends ViewColumns> = [Extract<VC[keyof VC]["base"], string>] extends [never] ? false : true
