import type { Nullable, SqlTypeShape } from "./sql-type-shape.ts"
import type { ObjectOf, ReplaceProp } from "./type-utils.ts"
import type { StarKeys } from "./jsql-view-follow.ts"
import type { OptionalRead, StarRef, StarViewRead, ViewColumn, ViewColumnOf, ViewColumns } from "./jsql-view-lineage.ts"
import type { JsqlViewSettled } from "./jsql-view-follow-names.ts"

/*
 * SQLT-84, SQLT-86 (SCHEMA-Q6): after a source of a SQLite view is created again, a `*` over it gives the new
 * source's columns, as SQLite expands `*` again when it reads the view (jsql-view-breaks.ts calls this). #431: a `*`
 * over a view too (its columns keep {@link StarViewRead}: their `follow` is what the view's column follows, passed
 * on), and a bare reference to a column of the source takes the new source's type (SQLite reads the view again).
 */

/** The key a re-expanded column has until the view is named again (no column key holds a NUL). */
type NewKey<Col extends string> = `\u0000${Col}`

/**
 * The view's `*` columns of `Tab` replaced, at the place of the first, by the new source's columns (nullable where the
 * `*` was on the optional side of an outer join), then named again as SQLite does; then the bare references retyped.
 */
export type JsqlViewReexpanded<
	V,
	Tab extends string,
	D,
	DC extends Record<string, SqlTypeShape>,
	DO extends readonly string[],
> = V extends {
	columns: infer C
	order: infer O extends readonly string[]
	view_columns: infer VC extends ViewColumns
}
	? StarKeys<VC, Tab> | ViewStarKeys<VC, Tab> extends infer Gone extends string
		? [Gone] extends [never]
			? Retyped<V, Tab, DC>
			: (
						VC[Gone & keyof VC]["follow"] extends { nullable: true }
							? true
							: [Extract<VC[Gone & keyof VC]["reads"], OptionalRead<Tab>>] extends [never]
								? false
								: true
				  ) extends infer N extends boolean
				? {
						[I in keyof DO]: [
							NewKey<DO[I]>,
							N extends true ? Nullable<DC[DO[I] & keyof DC]> : DC[DO[I] & keyof DC],
							DO[I] extends keyof Spelled<D> ? Spelled<D>[DO[I]] : DO[I],
						]
					}[number] extends infer New extends readonly [string, SqlTypeShape, unknown]
					? Spliced<O, Gone, { [I in keyof DO]: NewKey<DO[I]> }> extends infer O2 extends readonly string[]
						? Retyped<
								JsqlViewSettled<
									ReplaceProp<
										ReplaceProp<
											ReplaceProp<
												WithOrderAll<
													WithoutSpelled<V, Gone>,
													Gone,
													{ [I in keyof DO]: NewKey<DO[I]> }
												>,
												"columns",
												ObjectOf<Exclude<Own<C>, readonly [Gone, unknown]> | Two<New, 1>>
											>,
											"order",
											O2
										>,
										"view_columns",
										ObjectOf<
											| Exclude<Own<VC>, readonly [Gone, unknown]>
											| (New extends readonly [infer K, unknown, unknown]
													? [
															K,
															NewColumn<
																Tab,
																D,
																K extends NewKey<infer Col> ? Col : never,
																N
															>,
														]
													: never)
										>
									>,
									O2,
									Two<New, 2>
								>,
								Tab,
								DC
							>
						: V
					: V
				: V
		: V
	: V

/** #431: the keys of the columns a `*` over the view `Tab` gives ({@link StarViewRead}). */
type ViewStarKeys<VC extends ViewColumns, Tab extends string> = {
	[K in keyof VC]-?: StarViewRead<Tab> extends VC[K]["reads"] ? K : never
}[keyof VC]

/**
 * #431: the record of the column `Col` a `*` over the new source `D` gives: over a table, the table's; over a view,
 * what that view's column reads and follows, passed on (nullable through the outer join `N`).
 */
type NewColumn<Tab extends string, D, Col extends string, N extends boolean> = (
	N extends true ? OptionalRead<Tab> : never
) extends infer Opt
	? D extends { kind: "view"; view_columns: infer DVC extends ViewColumns }
		? Col extends keyof DVC
			? DVC[Col] extends ViewColumn<infer R, infer F, unknown>
				? ViewColumnOf<`${Tab}.${Col}` | R | StarViewRead<Tab> | Opt, Passed<F, N>>
				: never
			: ViewColumnOf<`${Tab}.${Col}` | StarViewRead<Tab> | Opt>
		: ViewColumnOf<`${Tab}.${Col}` | Opt, StarRef<Tab, N>>
	: never

/** A view column's follow ref through a `*` (nullable through an outer join `N`), as parse-select-follow.ts passes it. */
type Passed<F, N extends boolean> = F extends { star: infer St; nullable: infer N0 }
	? StarRef<St, N extends true ? true : N0>
	: F

/**
 * #431: the view with each bare reference to a column `C` of `Tab` (its `follow` is `schema.name.C`) typed as the
 * new source's column (nullable on the optional side of an outer join, {@link OptionalRead}); the names it lacks are
 * the view's `lacks` (jsql-view-breaks.ts).
 */
type Retyped<V, Tab extends string, DC extends Record<string, SqlTypeShape>> = V extends {
	columns: infer C
	view_columns: infer VC extends ViewColumns
}
	? {
			[K in keyof VC]-?: VC[K]["follow"] extends `${Tab}.${infer Col}`
				? Col extends keyof DC
					? [K, [Extract<VC[K]["reads"], OptionalRead<Tab>>] extends [never] ? DC[Col] : Nullable<DC[Col]>]
					: never
				: never
		}[keyof VC] extends infer Hit extends readonly [PropertyKey, unknown]
		? [Hit] extends [never]
			? V
			: ReplaceProp<V, "columns", ObjectOf<Exclude<Own<C>, readonly [Hit[0], unknown]> | Hit>>
		: V
	: V

type Spelled<D> = D extends { spelled: infer S } ? S : {}

type Own<T> = { [P in keyof T]-?: [P, T[P]] }[keyof T]

type Two<New, I extends 1 | 2> = New extends readonly [infer K, infer T, infer S] ? [K, I extends 1 ? T : S] : never

/** The view without the `spelled` entries of the keys `K`. */
type WithoutSpelled<V, K> = V extends { spelled: infer S }
	? ReplaceProp<V, "spelled", ObjectOf<Exclude<Own<S>, readonly [K, unknown]>>>
	: V

/**
 * #432: the view's full order (`order_all`, kept while SQLite leaves a column out, jsql-view-follow-names.ts) with the
 * keys `Gone` replaced by `New` as in `order`, so a column left out of another source still comes back when a later
 * change frees a name for it.
 */
type WithOrderAll<V, Gone extends string, New extends readonly string[]> = V extends {
	order_all: infer A extends readonly string[]
}
	? ReplaceProp<V, "order_all", Spliced<A, Gone, New>>
	: V

/** `O` with the keys `Gone` out and `New` at the place of the first of them. Tail-recursive (#192). */
type Spliced<
	O extends readonly string[],
	Gone extends string,
	New extends readonly string[],
	Acc extends readonly string[] = [],
	Done extends boolean = false,
> = O extends readonly [infer H extends string, ...infer R extends readonly string[]]
	? H extends Gone
		? Spliced<R, Gone, New, Done extends true ? Acc : [...Acc, ...New], true>
		: Spliced<R, Gone, New, [...Acc, H], Done>
	: Acc
