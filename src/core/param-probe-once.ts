/**
 * One pass for parameters (#234). The retry loop of param-probe.ts parses a statement once per round, and a round ends
 * at the first clause that types a parameter. A parameter the text names exactly once is read by that one position
 * only, so nothing else in the statement can depend on its type: the clause that types it checks itself again with
 * the type, records the pair on the token stream (`SkipToken<M, pairs>`, src/lexer/parser-monad.ts) and the parse goes on.
 * When every parameter is typed that way the first parse is also the last one, and its result is the result of the
 * query. This file holds the "named once" test and the helpers of the clauses that go on (WHERE / ON / HAVING, the
 * cells of INSERT VALUES, SET lists, LIMIT / OFFSET); DECISIONS.md, "One pass for parameters".
 */
import type { EmptyExpressionParams } from "../parser/parse-expression-ast.ts"
import type { ParserSyntax } from "./dialect.ts"
import type { BindProbes, ProbeBinding, ProbeBindingsOf, SqlParamProbe } from "./param-probe.ts"
import type { Digit, NonZeroDigit, TokenChar } from "../lexer/sql-lexer-chars.ts"
import type { Inc } from "./type-utils.ts"

/**
 * A probe of a parameter the text names exactly once (`NamedOnce`, `PositionalOnce`). Nothing but that one position
 * reads it, so the clause that types it can go on (`BindOnceProbes`) instead of ending the round.
 */
type SqlOnceParamProbe<Key extends string | number> = { type: "param-probe"; arg: Key; nullable: false; once: true }

type OnceProbeOr<Once, Key extends string | number> = Once extends true ? SqlOnceParamProbe<Key> : SqlParamProbe<Key>

/** The probes of the first run: `InitialProbes`, with the parameters the text names once marked `once`. */
export type OnceProbes<V, Stmt extends string, Syntax extends ParserSyntax> = V extends readonly unknown[]
	? number extends V["length"]
		? EmptyExpressionParams
		: {
				[I in keyof V]: I extends `${infer N extends number}`
					? OnceProbeOr<PositionalOnce<Stmt, Syntax, N>, N>
					: never
			}
	: { [K in Extract<keyof V, string>]: OnceProbeOr<NamedOnce<Stmt, K>, K> }

/**
 * How often the text spells the parameter `Pat` (its sign and its name or number): 0, 1, or 2 for more. `Follow` are
 * the characters that would make the name or number longer (`:id` in `:idx`, `$1` in `$10`): such a place is another
 * parameter and is not counted. The count is taken in the text, not in the tokens, so the same letters in a string or
 * a comment, or a cast `::K`, count too: a parameter may be taken for named more than once (the slower, older path),
 * never the other way round.
 */
type CountInText<
	Text extends string,
	Pat extends string,
	Follow extends string,
	Seen extends 0 | 1 = 0,
> = Text extends `${string}${Pat}${infer After}`
	? After extends `${Follow}${string}`
		? CountInText<After, Pat, Follow, Seen>
		: Seen extends 1
			? 2
			: CountInText<After, Pat, Follow, 1>
	: Seen

/**
 * Whether the text names the parameter `K` exactly once, as `:K`, `@K` or `$K` (SQLT-30; where `@K` and `$K` are not
 * parameters they only make the answer `false`).
 */
type NamedOnce<Text extends string, K extends string> = [
	CountInText<Text, `:${K}`, TokenChar>,
	CountInText<Text, `@${K}`, TokenChar>,
	CountInText<Text, `$${K}`, TokenChar>,
] extends [1, 0, 0] | [0, 1, 0] | [0, 0, 1]
	? true
	: false

/**
 * Whether the text names the positional parameter with the 0-based index `N` exactly once: one `$N+1` in the text.
 * Where `?` is a parameter (SQLT-30) every `?` is a parameter of its own, read once; a text that numbers its
 * parameters (`?3`) is counted like `$3`, and one that mixes `?` and `?3` is not counted at all (`false`).
 */
type PositionalOnce<
	Text extends string,
	Syntax extends ParserSyntax,
	N extends number,
> = "question-params" extends Syntax
	? Text extends `${string}$${NonZeroDigit}${string}`
		? false
		: Text extends `${string}?${NonZeroDigit}${string}`
			? EveryQuestionNumbered<Text> extends true
				? CountInText<Text, `?${Inc<N>}`, Digit> extends 1
					? true
					: false
				: false
			: true
	: CountInText<Text, `$${Inc<N>}`, Digit> extends 1
		? true
		: false

/** Whether a digit follows every `?` of the text (no `?` is a parameter without a number). */
type EveryQuestionNumbered<Text extends string> = Text extends `${string}?${infer After}`
	? After extends `${NonZeroDigit}${string}`
		? EveryQuestionNumbered<After>
		: false
	: true

/** Whether every pair of `B` types a parameter that `Params` holds as a probe named once in the text. */
export type ProbesNamedOnce<Params, B extends readonly unknown[]> = B extends readonly [
	readonly [infer K, unknown],
	...infer T,
]
	? (K extends keyof Params ? Params[K] : Params extends readonly unknown[] ? Params[K & number] : never) extends {
			once: true
		}
		? ProbesNamedOnce<Params, T>
		: false
	: true

/**
 * #234, one pass. `Found` is what a clause gave whose value nothing else reads (WHERE, ON, HAVING): when it is a found
 * probe and every parameter in it is named once in the text, the result is `Params` with those parameters typed, and
 * the clause checks itself again with them (and again, until it finds no more), records the pairs on the token stream
 * (`SkipToken<M, pairs>`) and the parse goes on: the round that would have ended here is the last one. `null` for anything
 * else: the clause fails with `Found` and the retry loop binds it, as before.
 */
export type BindOnceProbes<Params, Found> =
	ProbeBindingsOf<Found> extends infer B extends readonly ProbeBinding[]
		? B extends readonly []
			? null
			: ProbesNamedOnce<Params, B> extends true
				? BindProbes<Params, B>
				: null
		: null

/** The keys of the unbound probes of parameters named once in the text, `never` when there is none. */
export type OnceLeftovers<Params> = OnceProbeKey<
	Params extends readonly unknown[] ? Params[number] : Params[keyof Params]
>

type OnceProbeKey<S> = S extends { type: "param-probe"; once: true; arg: infer K } ? K : never
