// #385, ERR-Q10 A, ERR-14: where an expression is written, for an error about it. An expression node keeps the place of
// its first token (`at`, the text after that token, as `AstCol` keeps it, #384) only in a text parsed again for the
// place of an error (`place-names`, src/core/error-statement.ts); a valid query parses with `at` unset and resolves
// without reading it (ERR-21).
import type { DbtyperErrorShape, ErrorPlace, ErrorPlaceFrom, Errors, FormatError } from "../dbtyper-error.ts"
import type { ErrorAtName } from "../lexer/parser-monad.ts"
import type { NameTokens } from "./resolve-expression-ident.ts"

/** The mark of a parameter probe's finding (`ParamProbeFound`, src/core/param-probe.ts). */
type ParamProbeShape = { __param_probe__: unknown }

/**
 * `Node` with `At` as its place, when `At` is known (`PeekToken<M, "name">` at the node's first token) and the node
 * keeps no place of its own (a name, `AstCol`, keeps its whole span). An intersection, not an interface: it is built
 * in a text parsed again for an error only (TLVL-9 is about the valid parse).
 */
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
export type ExpressionErrorAt<E, Ast> = E extends ErrorPlace | ErrorPlaceFrom | ParamProbeShape
	? E // ERR-21 (#393): a parameter probe's finding (CORE-6) is no error to place: a valid query reads it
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
 * src/parser/parse-select-grouped-aggregate.ts); with several calls (a union) at the first one written (#391), with
 * none it keeps no place.
 */
export type AggregateErrorAt<E extends DbtyperErrorShape, At> = [At] extends [never]
	? E
	: [FirstWritten<At & string>] extends [infer First extends string]
		? ErrorAtName<E, First>
		: E

/**
 * The place of a union written first: a place is the text after its token, so the first one ends with every other
 * one. `never` when none does.
 */
type FirstWritten<U extends string, All extends string = U> = U extends unknown
	? false extends (All extends unknown ? (U extends `${string}${All}` ? true : false) : never)
		? never
		: U
	: never

/**
 * #385, ERR-Q10 A: `true` for the code of an error found after parsing that is about an expression (types and
 * compatibility, 25xx-29xx; subquery, semantic, DDL, JOIN, CASE, operator, function and the other errors, 3xxx-5xxx),
 * which a node of the parsed statement places: an error of that code is parsed again with `place-names`
 * (src/core/error-statement.ts). One without a node to place it at keeps the first word of its statement (ERR-19).
 */
export type ExpressionPlaced<Code extends number> =
	`${Code}` extends `${"25" | "26" | "27" | "28" | "29" | "3" | "4" | "5"}${string}` ? true : false

/**
 * ERR-14, #391: error `E` about select item `Item` placed at its expression's first token (a parameter item at the
 * parameter), when known; else `E`.
 */
type SelectItemErrorAt<E, Item> = Item extends { ast: infer Ast }
	? ExpressionErrorAt<E, Ast>
	: Item extends { kind: "param"; at: infer At extends string }
		? E extends DbtyperErrorShape
			? ErrorAtName<E, At>
			: E
		: E

/** SEL-7: 3402 for select item `Ast` with no output name, at its first token (ERR-14, #391). */
export type ScalarItemNeedsAliasError<Ast> = ExpressionErrorAt<
	FormatError<Errors["SCALAR_EXPRESSION_IN_SELECT_REQUIRES_AS_ALIAS"], []>,
	Ast
>

/**
 * CORE-11: 3410 for output name `Dup` given twice, placed at the item that repeats it (ERR-14, #391): the second `Dup`
 * of `Names`, by position in `Items` when every item gives one name; with a `*` (several names), by position from the
 * end when no `*` follows that item (ERR-14, #393: `select *, ▶id◀`), else no place.
 */
export type DuplicateOutputColumnError<
	Items extends readonly unknown[],
	Names extends readonly string[],
	Dup,
> = RepeatedItemErrorAt<FormatError<Errors["DUPLICATE_OUTPUT_COLUMN"], [`\`${Dup & string}\``]>, Items, Names, Dup>

type RepeatedItemErrorAt<
	E,
	Items extends readonly unknown[],
	Names extends readonly string[],
	Dup,
	Seen extends boolean = false,
	I extends readonly 1[] = [],
> = Items["length"] extends Names["length"]
	? I["length"] extends Names["length"]
		? E
		: Names[I["length"]] extends Dup
			? Seen extends true
				? SelectItemErrorAt<E, Items[I["length"]]>
				: RepeatedItemErrorAt<E, Items, Names, Dup, true, [...I, 1]>
			: RepeatedItemErrorAt<E, Items, Names, Dup, Seen, [...I, 1]>
	: ItemFromEndErrorAt<E, Items, Names, SecondIndex<Names, Dup>>

/** The index in `Names` of the second `Dup`. */
type SecondIndex<
	Names extends readonly string[],
	Dup,
	Seen extends boolean = false,
	I extends readonly 1[] = [],
> = I["length"] extends Names["length"]
	? never
	: Names[I["length"]] extends Dup
		? Seen extends true
			? I["length"]
			: SecondIndex<Names, Dup, true, [...I, 1]>
		: SecondIndex<Names, Dup, Seen, [...I, 1]>

/** `E` at the item that gives name `Index` of `Names`, walking both from the end up to the last `*`. */
type ItemFromEndErrorAt<E, Items extends readonly unknown[], Names extends readonly string[], Index> = [
	Items,
	Names,
] extends [readonly [...infer Is, infer Last], readonly [...infer Ns extends readonly string[], unknown]]
	? Last extends { kind: "star" }
		? E
		: Ns["length"] extends Index
			? SelectItemErrorAt<E, Last>
			: ItemFromEndErrorAt<E, Is, Ns, Index>
	: E
