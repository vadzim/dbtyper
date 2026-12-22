import type { ParserMonad, PeekToken, SkipToken } from "../lexer/parser-monad.ts"
import type { AsIdent, TokenIdent, TokenKey } from "../lexer/sql-lexer.ts"

/** Longest `a` / `a.b` / `a.b.c` chain starting at an identifier (used by SELECT list fast path).
 * Also recognizes `alias.*` and `schema.table.*` via sentinel tuples `["__ats__", alias]` / `["__qts__", sch, tab]`.
 * `[rest, parts, written, at]`: `at` is the text after the chain's first token, the place of an error about the name
 * (#384, ERR-14: `▶users.nope◀`), kept only in a text parsed again for it (`null` else, `PeekToken<_, "name">`).
 */
export type MaximalIdentChain<Tokens extends ParserMonad> =
	PeekToken<Tokens> extends infer T1
		? AsIdent<T1> extends TokenIdent<infer A extends string>
			? SkipToken<Tokens> extends infer R1 extends ParserMonad
				? PeekToken<R1> extends TokenKey<".">
					? IdentChainAfterDot<SkipToken<R1>, A, PeekToken<Tokens, "name">>
					: [R1, readonly [A], WrittenOf<T1>, PeekToken<Tokens, "name">]
				: never
			: never
		: never

/**
 * After `a.`: `*`, or `b`, or `b.*`, or `b.c`. An alias of its own: a plain name does not pay for these levels (#231, #227).
 * `At`: where the chain is (src/parser/parse-expression-ast.ts `AstCol`).
 */
type IdentChainAfterDot<R2 extends ParserMonad, A extends string, At> =
	PeekToken<R2> extends TokenKey<"*">
		? [SkipToken<R2>, readonly ["__ats__", A], "", At]
		: PeekToken<R2> extends infer T2
			? AsIdent<T2> extends TokenIdent<infer B extends string>
				? SkipToken<R2> extends infer R3 extends ParserMonad
					? PeekToken<R3> extends TokenKey<".">
						? SkipToken<R3> extends infer R4 extends ParserMonad
							? PeekToken<R4> extends TokenKey<"*">
								? [SkipToken<R4>, readonly ["__qts__", A, B], "", At]
								: PeekToken<R4> extends infer T4
									? AsIdent<T4> extends TokenIdent<infer C extends string>
										? [SkipToken<R4>, readonly [A, B, C], WrittenOf<T4>, At]
										: never
									: never
							: never
						: [R3, readonly [A, B], WrittenOf<T2>, At]
					: never
				: never
			: never

/** SQLite (SQLT-67): how an identifier token was written in the query; "" when the token does not say. */
type WrittenOf<T> = T extends { written: infer W extends string } ? W : ""

/**
 * SQLT-84, #426: the `pos` of a name whose first token is the current one of `Tokens` (`AstCol`): the text from that
 * token on, in the SELECT of a SQLite CREATE VIEW only (`viewFrom`); `null` elsewhere, so other queries keep one node
 * per name.
 */
export type NamePos<Db, Tokens extends ParserMonad> = Db extends { viewFrom: string }
	? PeekToken<Tokens> extends { from: infer F extends string }
		? F
		: null
	: null
