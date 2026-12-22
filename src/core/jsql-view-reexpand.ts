import type { Nullable, SqlTypeShape } from "./sql-type-shape.ts"
import type { ObjectOf, ReplaceProp } from "./type-utils.ts"
import type { StarKeys } from "./jsql-view-follow.ts"
import type { StarRef, ViewColumnOf, ViewColumns } from "./jsql-view-lineage.ts"
import type { JsqlViewSettled } from "./jsql-view-follow-names.ts"

/*
 * SQLT-84, SQLT-86 (SCHEMA-Q6): after a source of a SQLite view is created again, a `*` over it gives the new
 * source's columns, as SQLite expands `*` again when it reads the view (jsql-view-breaks.ts calls this).
 */

/** The key a re-expanded column has until the view is named again (no column key holds a NUL). */
type NewKey<Col extends string> = `\u0000${Col}`

/**
 * The view's `*` columns of `Tab` replaced, at the place of the first, by the new source's columns (nullable where the
 * `*` was on the optional side of an outer join), then named again as SQLite does.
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
	? StarKeys<VC, Tab> extends infer Gone extends string
		? [Gone] extends [never]
			? V
			: (
						VC[Gone & keyof VC]["follow"] extends { nullable: infer N extends boolean } ? N : false
				  ) extends infer N extends boolean
				? {
						[I in keyof DO]: [
							NewKey<DO[I]>,
							N extends true ? Nullable<DC[DO[I] & keyof DC]> : DC[DO[I] & keyof DC],
							DO[I] extends keyof Spelled<D> ? Spelled<D>[DO[I]] : DO[I],
						]
					}[number] extends infer New extends readonly [string, SqlTypeShape, unknown]
					? Spliced<O, Gone, { [I in keyof DO]: NewKey<DO[I]> }> extends infer O2 extends readonly string[]
						? JsqlViewSettled<
								ReplaceProp<
									ReplaceProp<
										ReplaceProp<
											WithoutSpelled<V, Gone>,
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
														ViewColumnOf<
															`${Tab}.${K extends NewKey<infer Col> ? Col : never}`,
															StarRef<Tab, N>
														>,
													]
												: never)
									>
								>,
								O2,
								Two<New, 2>
							>
						: V
					: V
				: V
		: V
	: V

type Spelled<D> = D extends { spelled: infer S } ? S : {}

type Own<T> = { [P in keyof T]-?: [P, T[P]] }[keyof T]

type Two<New, I extends 1 | 2> = New extends readonly [infer K, infer T, infer S] ? [K, I extends 1 ? T : S] : never

/** The view without the `spelled` entries of the keys `K`. */
type WithoutSpelled<V, K> = V extends { spelled: infer S }
	? ReplaceProp<V, "spelled", ObjectOf<Exclude<Own<S>, readonly [K, unknown]>>>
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
