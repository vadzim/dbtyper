/**
 * Lengths of string literal types, for the error text only (ERR-14, ERR-15, ERR-20, ERR-21; src/core/error-place-text.ts):
 * a text is measured in steps of 16, 64 and 256 characters, so that a text of tens of thousands of characters stays far
 * below TypeScript's 1000 steps of a tail-recursive type (TS2589). A placeholder followed by another one matches one
 * character: one code point on TypeScript 7, one UTF-16 unit on TypeScript 6 ({@link WideCount} adds the second unit
 * of a character outside the BMP on TypeScript 7, ERR-15).
 */
import type { AstralTable } from "./astral-table.ts"
import type { Digit } from "../lexer/sql-lexer-chars.ts"

/** `S` without its first 16 characters, `never` when shorter. */
type D16<S extends string> =
	S extends `${infer _0}${infer _1}${infer _2}${infer _3}${infer _4}${infer _5}${infer _6}${infer _7}${infer _8}${infer _9}${infer _a}${infer _b}${infer _c}${infer _d}${infer _e}${infer _f}${infer R}`
		? R
		: never

type D8<S extends string> =
	S extends `${infer _0}${infer _1}${infer _2}${infer _3}${infer _4}${infer _5}${infer _6}${infer _7}${infer R}`
		? R
		: never

type D4<S extends string> = S extends `${infer _0}${infer _1}${infer _2}${infer _3}${infer R}` ? R : never

type D1<S extends string> = S extends `${infer _0}${infer R}` ? R : never

type D64<S extends string> = D16<D16<D16<D16<S>>>>

type D256<S extends string> = D64<D64<D64<D64<S>>>>

/** The lengths {@link AtLeast} and {@link DropFirst} know. */
type Size = 25 | 41 | 64 | 160 | 256 | 301 | 352 | 10001

/** `S` without its first `N` characters, `never` when shorter. */
export type DropFirst<S extends string, N extends Size> = N extends 25
	? D1<D8<D16<S>>>
	: N extends 41
		? D1<D8<D16<D16<S>>>>
		: N extends 64
			? D64<S>
			: N extends 160
				? D16<D16<D64<D64<S>>>>
				: N extends 256
					? D256<S>
					: N extends 301
						? D1<D4<D8<D16<D16<D256<S>>>>>>
						: N extends 352
							? D16<D16<D64<D256<S>>>>
							: DropMany<S, 39> extends infer R extends string
								? D1<D16<R>> // 39 * 256 + 16 + 1 = 10001
								: never

/** `S` without its first `256 * Count` characters, `never` when shorter: one step per 256 characters. */
type DropMany<S extends string, Count extends number, Done extends unknown[] = []> = Done["length"] extends Count
	? S
	: [D256<S>] extends [never]
		? never
		: DropMany<D256<S>, Count, [...Done, 0]>

/**
 * LIM-1 (src/parser/statement-limits.ts): `true` when `S` has more than 1,000 characters, sixteen a step; a text shorter
 * than 16 characters takes one step.
 */
export type LongerThan1000<S extends string, Steps extends readonly unknown[] = []> = Steps["length"] extends 62
	? [D1<D8<S>>] extends [never] // 62 * 16 + 9 = 1001
		? false
		: true
	: [D16<S>] extends [never]
		? false
		: LongerThan1000<D16<S>, [...Steps, 0]>

/** `true` when `S` has at least `N` characters. */
export type AtLeast<S extends string, N extends Size> = [DropFirst<S, N>] extends [never] ? false : true

/** The first 40 characters of `S` (`S` itself when shorter). */
export type First40<S extends string> =
	Take16<S> extends [infer A extends string, infer R1 extends string]
		? Take16<R1> extends [infer B extends string, infer R2 extends string]
			? Take8<R2> extends [infer C extends string, string]
				? `${A}${B}${C}`
				: S
			: S
		: S

type Take16<S extends string> =
	S extends `${infer _0}${infer _1}${infer _2}${infer _3}${infer _4}${infer _5}${infer _6}${infer _7}${infer _8}${infer _9}${infer _a}${infer _b}${infer _c}${infer _d}${infer _e}${infer _f}${infer R}`
		? [`${_0}${_1}${_2}${_3}${_4}${_5}${_6}${_7}${_8}${_9}${_a}${_b}${_c}${_d}${_e}${_f}`, R]
		: never

type Take8<S extends string> =
	S extends `${infer _0}${infer _1}${infer _2}${infer _3}${infer _4}${infer _5}${infer _6}${infer _7}${infer R}`
		? [`${_0}${_1}${_2}${_3}${_4}${_5}${_6}${_7}`, R]
		: never

/**
 * A count as a decimal string written lowest digit first (`"21"` is 12): adding to it reads one digit a step, where a
 * tuple counter spreads a longer tuple at every step (each element of it is an instantiation).
 */
export type Count = string

/** `C + K` (`K` from 0 to 18). */
export type CountAdd<C extends Count, K extends number> = C extends `${infer D extends Digit}${infer Rest}`
	? DigitSum<D, K> extends [infer Low extends Digit, infer Carry extends number]
		? `${Low}${Carry extends 0 ? Rest : CountAdd<Rest, Carry>}`
		: never
	: K extends 0
		? ""
		: `${K}` extends `${infer T extends Digit}${infer U extends Digit}`
			? `${U}${T}`
			: `${K}`

/** The number `N` as a {@link Count} (`""` for 0). */
export type NumberCount<N extends number> = N extends 0 ? "" : Reverse<`${N}`>

/** `C` as a number. */
export type CountValue<C extends Count> = Reverse<C> extends `${infer N extends number}` ? N : 0

/** The count of the characters of `S`, sixteen a step where it can. */
export type CountLength<S extends string, C extends Count = ""> = [D16<S>] extends [never]
	? S extends `${infer _0}${infer R}`
		? CountLength<R, CountAdd<C, 1>>
		: C
	: CountLength<D16<S>, CountAdd<C, 16>>

type DigitOf = { "0": []; "1": [0]; "2": [0, 0]; "3": [0, 0, 0]; "4": [0, 0, 0, 0]; "5": [0, 0, 0, 0, 0] } & {
	"6": [0, 0, 0, 0, 0, 0]
	"7": [0, 0, 0, 0, 0, 0, 0]
	"8": [0, 0, 0, 0, 0, 0, 0, 0]
	"9": [0, 0, 0, 0, 0, 0, 0, 0, 0]
}

/** `[last digit, carry]` of `D + K`. */
type DigitSum<D extends Digit, K extends number> = `${[...DigitOf[D], ...Upto<K>]["length"] & number}` extends infer S
	? S extends `${infer T extends number}${infer U extends Digit}`
		? [U, T]
		: S extends Digit
			? [S, 0]
			: never
	: never

/** A tuple of `K` elements (`K` up to 18: small tuples only). */
type Upto<K extends number, Acc extends unknown[] = []> = Acc["length"] extends K ? Acc : Upto<K, [...Acc, 0]>

type Reverse<S extends string, Acc extends string = ""> = S extends `${infer C}${infer R}`
	? Reverse<R, `${C}${Acc}`>
	: Acc

/**
 * ERR-15 (#387): `C` plus the number of characters of `S` outside the BMP that the splitting above counted as one
 * where a column counts two UTF-16 units: on TypeScript 7 the characters of {@link AstralTable}, sixteen a step (below the
 * 1000 steps of a tail-recursive type for the 10 000 characters a place is given for, ERR-21); on TypeScript 6,
 * which splits by UTF-16 unit and counted them as two already, none.
 */
export type WideCount<S extends string, C extends Count> = SplitsByUnit extends true ? C : WideCountOf<S, C>

type SplitsByUnit = "\u{1F600}" extends `${infer _}${infer R}` ? (R extends "" ? false : true) : false

type WideCountOf<
	S extends string,
	C extends Count,
> = S extends `${infer _0}${infer _1}${infer _2}${infer _3}${infer _4}${infer _5}${infer _6}${infer _7}${infer _8}${infer _9}${infer _a}${infer _b}${infer _c}${infer _d}${infer _e}${infer _f}${infer R}`
	? [
			...Wide<_0>,
			...Wide<_1>,
			...Wide<_2>,
			...Wide<_3>,
			...Wide<_4>,
			...Wide<_5>,
			...Wide<_6>,
			...Wide<_7>,
			...Wide<_8>,
			...Wide<_9>,
			...Wide<_a>,
			...Wide<_b>,
			...Wide<_c>,
			...Wide<_d>,
			...Wide<_e>,
			...Wide<_f>,
		]["length"] extends infer N extends number
		? WideCountOf<R, CountAdd<C, N>>
		: never
	: S extends `${infer Ch}${infer R}`
		? WideCountOf<R, CountAdd<C, Wide<Ch>["length"]>>
		: C

/** `[0]` for a character of {@link AstralTable}, else `[]`. */
type Wide<Ch extends string> = AstralTable extends `${string}${Ch}${string}` ? [0] : []
