import type { DialectFact } from "../core/dialect.ts"
import type { Nullable, SqlTypeShape } from "../core/sql-type-shape.ts"
import type { AstBinary } from "./parse-expression-ast.ts"

/**
 * #319 (SQLT-35): `a / b` and `a % b` where the dialect returns NULL for a zero divisor (its `zeroDivisor` fact;
 * SQLite, where PostgreSQL raises an error). The parser marks such a node (`zero_null`) unless the divisor is a
 * non-zero number literal, and the resolver makes its result nullable ({@link ZeroDivisorResult}).
 */
export interface ZeroNullBinary<K, L, R> extends AstBinary<K, L, R> {
	zero_null: true
}

/**
 * Whether `R` as a divisor of `/` (`K` "mul") or `%` (`K` "mod") may give NULL in the dialect of `Db`. `%` works on
 * integers (SQLite casts `0.5` to 0), so only an integer literal is a safe divisor there.
 */
export type IsZeroNullDivisor<R, Db, K extends "mul" | "mod" = "mul"> =
	DialectFact<Db, "zeroDivisor"> extends "null"
		? (K extends "mod" ? IsNonZeroInteger<R> : IsNonZeroNumber<R>) extends true
			? false
			: true
		: false

/** `a % b` (or a `/` node), marked when the divisor may give NULL. */
export type DivisionNode<K extends "mul" | "mod", L, R, Db> =
	IsZeroNullDivisor<R, Db, K> extends true ? ZeroNullBinary<K, L, R> : AstBinary<K, L, R>

/** The result of an arithmetic node: nullable when it is a marked division. */
export type ZeroDivisorResult<Ast, Res> = Ast extends { zero_null: true }
	? Res extends SqlTypeShape
		? Nullable<Res>
		: Res
	: Res

/** A number literal that is not zero, also with a sign (`x / -2`). */
type IsNonZeroNumber<R> = R extends { kind: "number"; raw: infer Raw extends string }
	? NonZeroRaw<Lowercase<Raw>>
	: R extends { kind: "neg"; inner: infer I }
		? IsNonZeroNumber<I>
		: false

/** A non-zero integer literal (no fraction, no exponent), also with a sign. */
type IsNonZeroInteger<R> = R extends { kind: "number"; raw: infer Raw extends string }
	? Lowercase<Raw> extends `${string}${"." | "e"}${string}`
		? false
		: NonZeroRaw<Raw>
	: R extends { kind: "neg"; inner: infer I }
		? IsNonZeroInteger<I>
		: false

type NonZeroDigit = "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9"

/** A literal is non-zero when its digits before an exponent hold one that is not 0. */
type NonZeroRaw<Raw extends string> = (
	Raw extends `${infer M}e${string}` ? M : Raw
) extends `${string}${NonZeroDigit}${string}`
	? true
	: false
