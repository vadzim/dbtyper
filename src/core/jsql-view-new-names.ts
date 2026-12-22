import type { FoldAsciiCase } from "../lexer/sql-lexer-chars.ts"
import type { ObjectOf, PropertyPair as Pair } from "./type-utils.ts"
import type { JsqlDataShape, JsqlSelectStatementResult } from "./jsql-shapes.ts"
import type { DialectFact } from "./dialect.ts"
import type { SqlTypeShape } from "./sql-type-shape.ts"
import type { FirstDuplicateName } from "../parser/set-operation-types.ts"
import type { FoldedNames } from "../parser/parser-scope.ts"
import type { UntrackedRead, ViewColumnOf } from "./jsql-view-lineage.ts"
import type { LeftOutKey, Unique } from "./jsql-view-follow-names.ts"

/*
 * SQLT-84, #415: the names of a new SQLite view's columns, as SQLite names them at CREATE VIEW (the names after an
 * ALTER are jsql-view-follow-names.ts).
 */

/**
 * #415: the names SQLite gives a new view's output names `O` (as written): one already taken, case-insensitively, gets
 * `:n` (`select a, c as A` is `a, A:1`), as after an ALTER, and one SQLite numbers at random is left out (#423).
 * `[kept, bases, out]`: `[name, position]` of each kept column in order, `[folded name, base]` of each that is not
 * its base, and `[position, name]` of each left out (#425). Tail-recursive (#192).
 */
type JsqlViewNewNames<
	O extends readonly string[],
	Taken extends string = never,
	Acc extends readonly (readonly [string, string])[] = [],
	Bases extends Pair = never,
	Out extends Pair = never,
	I extends readonly 1[] = [],
> = O extends readonly [infer K extends string, ...infer R extends readonly string[]]
	? Unique<K, Taken> extends infer N extends string
		? [N] extends [never]
			? JsqlViewNewNames<R, Taken, Acc, Bases, Out | [`${I["length"]}`, K], [...I, 1]>
			: JsqlViewNewNames<
					R,
					Taken | FoldAsciiCase<N>,
					[...Acc, [N, `${I["length"]}`]],
					N extends K ? Bases : Bases | [FoldAsciiCase<N>, K],
					Out,
					[...I, 1]
				>
		: never
	: [Acc, Bases, Out]

/** The entries `[name, position]` of `Kept` (a type parameter, so the mapped type keeps the tuple): `L` at each place. */
type KeptAt<Kept extends readonly (readonly [string, string])[], L> = { [J in keyof Kept]: L[Kept[J][1] & keyof L] }

type KeptNames<Kept extends readonly (readonly [string, string])[]> = { [J in keyof Kept]: Kept[J][0] }

/** The field `F` (`lineage`, `follow`; positional) of `Sel` at the kept places only (`never`: `Sel` has none). */
type KeptField<Sel, F extends string, Kept extends readonly (readonly [string, string])[]> = Sel extends {
	[P in F]: infer L
}
	? [F, KeptAt<Kept, L>]
	: never

/**
 * The type of the output column at position `P` (names `O`): its own (`view_types`, #437: a name repeated as
 * written or through `*` shares one `returning` key), else the type under its name.
 */
type TypeAt<Sel extends JsqlSelectStatementResult, O extends readonly string[], P extends string> = Sel extends {
	view_types: infer VT extends readonly SqlTypeShape[]
}
	? VT[P & keyof VT]
	: Sel["returning"][O[P & keyof O] & keyof Sel["returning"]]

/** The positional field `F` of `Sel` at `P` when it has one per output column, else `Else`. */
type PositionalAt<Sel, F extends string, N extends number, P extends string, Else> = Sel extends {
	[Q in F]: infer L extends readonly unknown[]
}
	? L["length"] extends N
		? P extends keyof L
			? L[P]
			: Else
		: Else
	: Else

/**
 * #415: SQLite names a view's columns as it names them after an ALTER: an output name that
 * meets an earlier one case-insensitively (`select a, c as A`) gets `:1`, so neither column is lost when the view's
 * columns are keyed by their folded names; `view_bases` keeps the names as written for the columns' `base`, and
 * `view_left_out` (#425) the columns SQLite numbers at random: `[position, name, type, reads, follow]`, which
 * {@link JsqlViewWithLeftOut} stores. One rebuild from pairs (#192).
 */
export type JsqlViewSelectNamed<Db, Sel extends JsqlSelectStatementResult> =
	DialectFact<Db, "viewsFollowTables"> extends true
		? Sel extends { order: infer O extends readonly string[] }
			? [FirstDuplicateName<FoldedNames<O>>] extends [never]
				? Sel
				: JsqlViewNewNames<O> extends [
							infer Kept extends readonly (readonly [string, string])[],
							infer B extends Pair,
							infer Out extends Pair,
					  ]
					? {
							[J in keyof Kept & `${number}`]: [Kept[J][0], TypeAt<Sel, O, Kept[J][1]>]
						}[keyof Kept & `${number}`] extends infer Ret extends readonly [string, SqlTypeShape]
						? { [P in keyof Sel]-?: [P, Sel[P]] }[keyof Sel] extends infer Own extends Pair
							? ObjectOf<
									| Exclude<
											Own,
											readonly [
												(
													| "lineage"
													| "follow"
													| "returning"
													| "order"
													| "view_bases"
													| "view_types"
												),
												unknown,
											]
									  >
									| KeptField<Sel, "lineage", Kept>
									| KeptField<Sel, "follow", Kept>
									| ["returning", ObjectOf<Ret>]
									| ["order", KeptNames<Kept>]
									| ["view_bases", ObjectOf<B>]
									| ([Out] extends [never]
											? never
											: [
													"view_left_out",
													Out extends readonly [infer P extends string, infer K]
														? readonly [
																P,
																K,
																TypeAt<Sel, O, P>,
																PositionalAt<
																	Sel,
																	"lineage",
																	O["length"],
																	P,
																	UntrackedRead
																>,
																PositionalAt<Sel, "follow", O["length"], P, null>,
															]
														: never,
												])
								> extends infer S2 extends JsqlSelectStatementResult
								? S2
								: Sel
							: Sel
						: Sel
					: Sel
			: Sel
		: Sel

/**
 * #425: the new view `Data` with the columns its select `Sel` left out (`view_left_out`, {@link JsqlViewSelectNamed}):
 * in `view_columns` under a {@link LeftOutKey} with their name as `base`, their types in `left_out`, their places in
 * `order_all` ({@link JsqlViewNamed}).
 */
export type JsqlViewWithLeftOut<Data extends JsqlDataShape, Sel> = Sel extends {
	view_left_out: infer H extends readonly [string, string, unknown, unknown, unknown]
}
	? Data extends { order: infer O extends readonly string[]; view_columns: infer VC }
		? { [P in keyof Data]-?: [P, Data[P]] }[keyof Data] extends infer Own extends Pair
			? ObjectOf<
					| Exclude<Own, readonly ["view_columns", unknown]>
					| [
							"view_columns",
							ObjectOf<
								| { [P in keyof VC]-?: [P, VC[P]] }[keyof VC]
								| (H extends readonly [infer P extends string, infer K, unknown, infer R, infer F]
										? [LeftOutKey<ParseInt<P>>, ViewColumnOf<R, [F] extends [never] ? null : F, K>]
										: never)
							>,
					  ]
					| [
							"left_out",
							ObjectOf<
								H extends readonly [infer P extends string, unknown, infer T, unknown, unknown]
									? [LeftOutKey<ParseInt<P>>, T]
									: never
							>,
					  ]
					| ["order_all", Interleaved<O, H[0]>]
				> extends infer V2 extends JsqlDataShape
				? V2
				: Data
			: Data
		: Data
	: Data

type ParseInt<P extends string> = P extends `${infer N extends number}` ? N : never

/** The shown keys `O` with the left-out keys at their places `At` (positions). Tail-recursive (#192). */
type Interleaved<
	O extends readonly string[],
	At extends string,
	Acc extends readonly string[] = [],
> = `${Acc["length"]}` extends At
	? Interleaved<O, At, [...Acc, LeftOutKey<Acc["length"]>]>
	: O extends readonly [infer H extends string, ...infer R extends readonly string[]]
		? Interleaved<R, At, [...Acc, H]>
		: Acc
