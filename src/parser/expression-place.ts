// #385, ERR-Q10 A, ERR-14: where an expression is written, for an error about it. An expression node keeps the place of
// its first token (`at`, the text after that token, as `AstCol` keeps it, #384) only in a text parsed again for the
// place of an error (`place-names`, src/core/error-statement.ts); a valid query parses with `at` unset and resolves
// without reading it (ERR-21).
import type { DbtyperErrorShape, ErrorPlace, ErrorPlaceFrom } from "../dbtyper-error.ts"
import type { ErrorAtName } from "../lexer/parser-monad.ts"
import type { NameTokens } from "./resolve-expression-ident.ts"

/**
 * The parse result `[rest, node, env]` with `At` as the place of its node, when `At` is known (`PeekToken<M, "name">`
 * at the node's first token) and the node keeps no place of its own (a name, `AstCol`, keeps its whole span). An
 * intersection, not an interface: it is built in a text parsed again for an error only (TLVL-9 is about the valid
 * parse).
 */
export type WithNodeAt<R, At> = At extends string
	? R extends [infer Rest, infer Node, infer Env]
		? Node extends DbtyperErrorShape
			? R
			: [Rest, NodeAt<Node, At>, Env]
		: R
	: R

/** `Node` with `At` as its place, unless it keeps one (see {@link WithNodeAt}). */
export type NodeAt<Node, At> = At extends string
	? Node extends { at: string } | DbtyperErrorShape
		? Node
		: Node & { at: At }
	: Node

/**
 * ERR-14: error `E` of expression `Ast` placed at the expression's first token (a name as a whole, `▶u.name◀`), when
 * `E` has no place yet (an error of an operand, or about a name, is placed where it was found) and that token's place
 * is known. Read on the error path only.
 */
export type ExpressionErrorAt<E, Ast> = E extends ErrorPlace | ErrorPlaceFrom
	? E
	: E extends DbtyperErrorShape
		? FirstTokenAt<Ast> extends [infer At extends string, infer Tokens extends number]
			? ErrorAtName<E, At, Tokens>
			: E
		: E

/**
 * `[place, tokens]` of the first token of `Ast`: its own, else that of its leftmost operand (`a + b`, `x between …`,
 * `x[1]`, `x::int`); a name spans its tokens (`a.b` three). `null` when no node on the way keeps one.
 */
type FirstTokenAt<Ast> = Ast extends { at: infer At extends string }
	? [At, Ast extends { kind: "col"; parts: infer P extends readonly unknown[] } ? NameTokens<P> : 1]
	: Ast extends { left: infer L }
		? FirstTokenAt<L>
		: Ast extends { expr: infer X }
			? FirstTokenAt<X>
			: Ast extends { base: infer B }
				? FirstTokenAt<B>
				: null

/**
 * ERR-14: error `E` about an aggregate call placed at the call's name, `At` (`AggregateCallAt`,
 * src/parser/parse-select-grouped-aggregate.ts); with several calls (a union) or none it keeps no place.
 */
export type AggregateErrorAt<E extends DbtyperErrorShape, At> = [At] extends [never]
	? E
	: IsSingle<At> extends true
		? At extends string
			? ErrorAtName<E, At>
			: E
		: E

type IsSingle<U, All = U> = U extends unknown ? ([All] extends [U] ? true : false) : never

/**
 * #385, ERR-Q10 A: `true` for the code of an error found after parsing that is about an expression (types and
 * compatibility, 25xx-29xx; subquery, semantic, DDL, JOIN, CASE, operator, function and the other errors, 3xxx-5xxx),
 * which a node of the parsed statement places: an error of that code is parsed again with `place-names`
 * (src/core/error-statement.ts). One without a node to place it at keeps the first word of its statement (ERR-19).
 */
export type ExpressionPlaced<Code extends number> =
	`${Code}` extends `${"25" | "26" | "27" | "28" | "29" | "3" | "4" | "5"}${string}` ? true : false
