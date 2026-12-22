import type { JsqlDatabaseShape } from "../core/jsql-shapes.ts"
import type { DbDialectOnlyError } from "../core/dialect.ts"
import type { PeekToken, SkipToken, ParserMonad } from "../lexer/parser-monad.ts"
import type { TokenIdent, TokenKey } from "../lexer/sql-lexer.ts"
import type { ErrorAt } from "../lexer/error-places.ts"
import type { DbtyperErrorShape, Errors, FormatError } from "../dbtyper-error.ts"
import type { ExprEnvOf, ExpressionParamsShape, ScalarExprAst } from "./parse-expression-ast.ts"
import type { ParseExpressionAST } from "./parse-expression.ts"
import type { ResolveExpressionAST } from "./resolve-expression.ts"
import type { ScopeMap } from "./parser-scope.ts"
import type { WithErrorClause } from "./resolve-column-ref.ts"
import type { RawSelectItem } from "./parse-select.ts"
import type { WithoutPlaces } from "./ast-children.ts"

/**
 * SEL-50 (#407): the PostgreSQL grouping-set forms of a GROUP BY item, `ROLLUP (…)`, `CUBE (…)`, `GROUPING SETS (…)`
 * and `()`. Every expression in them is a key for SEL-27 (`keys`). What the result typing needs of them is two facts
 * of the sets an item stands for, so the sets are never expanded (`CUBE` of n keys is 2ⁿ sets):
 * - `always`: the keys (place-free trees, a union) that are in every one of its sets; a key that is not in the
 *   `always` of some item is missing from a set of the whole GROUP BY, so it is nullable in the result;
 * - `qual`: none of its sets is empty. CORE-30 counts the whole GROUP BY as qualifying only when every item does:
 *   any `ROLLUP`, `CUBE` or `()` makes it not qualify, also next to a plain key (`region, cube (city)`), although
 *   no set of that whole is empty and PostgreSQL returns no row for it over an empty table (the precise rule would be
 *   "some item qualifies"; the spec's is the safe one, reported as a SPEC-Q in #407).
 * `ROLLUP` and `CUBE` always include `()`; a `GROUPING SETS` list keeps the keys all its elements keep.
 */
export type GroupingSetInfo = { keys: readonly ScalarExprAst[]; always: unknown; qual: boolean }

/** The facts a GROUP BY key is resolved with, in one row. */
type GroupKeyCtx = {
	db: JsqlDatabaseShape
	scope: ScopeMap
	params: ExpressionParamsShape
	items: readonly RawSelectItem[]
}

/** The expression of `Item` when it is an expression item with the alias `Name`, `never` otherwise. */
type ItemAstWithAlias<Item, Name extends string> = Item extends {
	kind: "expr"
	ast: infer A extends ScalarExprAst
	as: Name
}
	? A
	: never

/** The expression of the select item named `Name` by its alias, `never` when no item has that alias (index walk, #208). */
type AliasItemAst<
	Items extends readonly RawSelectItem[],
	Name extends string,
	Before extends readonly 1[] = [],
> = Before["length"] extends Items["length"]
	? never
	: ItemAstWithAlias<Items[Before["length"]], Name> extends infer A extends ScalarExprAst
		? [A] extends [never]
			? AliasItemAst<Items, Name, [...Before, 1]>
			: A
		: never

/**
 * SEL-28: a GROUP BY key that is a bare output alias stands for that item's expression, when no column of the FROM
 * items has the name (as in both engines). `never` for any other key.
 */
export type GroupKeyOutputAlias<Items extends readonly RawSelectItem[], Ast extends ScalarExprAst> = Ast extends {
	kind: "col"
	parts: readonly [infer N extends string]
}
	? AliasItemAst<Items, N>
	: never

/** A key of a grouping-set form, resolved as a plain key is (`parse-select-group-by.ts`): the key, or the error. */
type GroupSetKey<Ast extends ScalarExprAst, G extends GroupKeyCtx> =
	ResolveExpressionAST<Ast, G["db"], G["scope"], G["params"]> extends infer Rv
		? Rv extends DbtyperErrorShape
			? [GroupKeyOutputAlias<G["items"], Ast>] extends [never]
				? WithErrorClause<Rv, "GROUP BY">
				: GroupKeyOutputAlias<G["items"], Ast>
			: Ast
		: never

/** The keys of a list (`(a, b)`, parsed as a row) or of one expression, resolved; the first error otherwise. */
type GroupSetKeys<
	Asts extends readonly ScalarExprAst[],
	G extends GroupKeyCtx,
	Acc extends readonly ScalarExprAst[] = [],
> = Asts extends readonly [infer H extends ScalarExprAst, ...infer T extends readonly ScalarExprAst[]]
	? GroupSetKey<H, G> extends infer K
		? K extends DbtyperErrorShape
			? K
			: K extends ScalarExprAst
				? GroupSetKeys<T, G, [...Acc, K]>
				: never
		: never
	: Acc

/** An element written as an expression: a row `(a, b)` is the list of its items, anything else one key. */
type ElementAsts<A> = A extends { kind: "row"; items: infer I extends readonly ScalarExprAst[] }
	? I
	: A extends ScalarExprAst
		? readonly [A]
		: never

/** The text with its leading whitespace dropped, lower-cased. */
type NextText<S> = S extends `${" " | "\t" | "\n" | "\r"}${infer R}` ? NextText<R> : Lowercase<S & string>

/**
 * Which grouping-set form starts at the token `Tok` with the text `After` after it (`PeekToken<M, "after">`, so the
 * word after it is read without consuming the stream, check-monad); `never`: a plain expression (a column named
 * `rollup`, a call `grouping(…)`). A comment between the word and its `(` is not looked through.
 */
export type GroupingSetForm<Tok, After> =
	Tok extends TokenIdent<"rollup" | "cube">
		? NextText<After> extends `(${string}`
			? "rollup"
			: never
		: Tok extends TokenIdent<"grouping">
			? NextText<After> extends `sets${infer R}`
				? NextText<R> extends `(${string}`
					? "sets"
					: never
				: never
			: Tok extends TokenKey<"(">
				? NextText<After> extends `)${string}`
					? "empty"
					: never
				: never

/**
 * One grouping-set form at `Tokens` (its {@link GroupingSetForm} is `Form`): `[rest, info or error]`. SQLite has
 * none of these forms: `dbtyper:1900` at the word.
 */
export type ParseGroupingSetForm<Tokens extends ParserMonad, G extends GroupKeyCtx, Form extends string> =
	DbDialectOnlyError<G["db"], "pg-grouping-sets"> extends infer OnlyErr extends DbtyperErrorShape
		? readonly [Tokens, ErrorAt<OnlyErr, PeekToken<Tokens, "place">>]
		: SkipToken<Tokens> extends infer R1 extends ParserMonad
			? Form extends "empty"
				? readonly [SkipToken<R1>, { keys: readonly []; always: never; qual: false }]
				: Form extends "rollup"
					? ParseRollupItems<SkipToken<R1>, G>
					: ParseSetsElements<SkipToken<SkipToken<R1>>, G> // `grouping sets (`, read by GroupingSetForm
			: never

/** After `ROLLUP (` / `CUBE (`: keys and key lists up to `)`. Both include `()`: nothing is always there. */
type ParseRollupItems<Tokens extends ParserMonad, G extends GroupKeyCtx, Acc extends readonly ScalarExprAst[] = []> =
	ParseExpressionAST<Tokens, ExprEnvOf<G["db"], G["params"], G["scope"]>> extends [
		infer R1 extends ParserMonad,
		infer Ast,
		infer _Env,
	]
		? Ast extends DbtyperErrorShape
			? readonly [R1, Ast]
			: GroupSetKeys<ElementAsts<Ast>, G> extends infer Ks
				? Ks extends DbtyperErrorShape
					? readonly [R1, Ks]
					: Ks extends readonly ScalarExprAst[]
						? PeekToken<R1> extends TokenKey<",">
							? ParseRollupItems<SkipToken<R1>, G, [...Acc, ...Ks]>
							: PeekToken<R1> extends TokenKey<")">
								? readonly [SkipToken<R1>, { keys: [...Acc, ...Ks]; always: never; qual: false }]
								: readonly [
										R1,
										ErrorAt<
											FormatError<Errors["EXPECTED_CLOSE_PAREN"], []>,
											PeekToken<R1, "place">
										>,
									]
						: never
				: never
		: never

/** One element of `GROUPING SETS (…)`: a nested form, or an expression that is one set. */
type ParseSetsElement<Tokens extends ParserMonad, G extends GroupKeyCtx> =
	GroupingSetForm<PeekToken<Tokens>, PeekToken<Tokens, "after">> extends infer F extends string
		? [F] extends [never]
			? ParseSetsExpression<Tokens, G>
			: ParseGroupingSetForm<Tokens, G, F>
		: never

type ParseSetsExpression<Tokens extends ParserMonad, G extends GroupKeyCtx> =
	ParseExpressionAST<Tokens, ExprEnvOf<G["db"], G["params"], G["scope"]>> extends [
		infer R1 extends ParserMonad,
		infer Ast,
		infer _Env,
	]
		? Ast extends DbtyperErrorShape
			? readonly [R1, Ast]
			: GroupSetKeys<ElementAsts<Ast>, G> extends infer Ks
				? Ks extends DbtyperErrorShape
					? readonly [R1, Ks]
					: Ks extends readonly ScalarExprAst[]
						? readonly [R1, { keys: Ks; always: WithoutPlaces<Ks[number]>; qual: true }]
						: never
				: never
		: never

/**
 * After `GROUPING SETS (`: the elements up to `)`. A key is always there when every element keeps it (`Extract` of
 * the place-free unions; `First`: no element read yet), and no set is empty when no element has an empty one.
 */
type ParseSetsElements<
	Tokens extends ParserMonad,
	G extends GroupKeyCtx,
	Acc extends GroupingSetInfo = { keys: []; always: never; qual: true },
	First extends boolean = true,
> =
	ParseSetsElement<Tokens, G> extends readonly [infer R1 extends ParserMonad, infer E]
		? E extends DbtyperErrorShape
			? readonly [R1, E]
			: E extends GroupingSetInfo
				? {
						keys: [...Acc["keys"], ...E["keys"]]
						always: First extends true ? E["always"] : Extract<Acc["always"], E["always"]>
						qual: [Acc["qual"], E["qual"]] extends [true, true] ? true : false
					} extends infer Next extends GroupingSetInfo
					? PeekToken<R1> extends TokenKey<",">
						? ParseSetsElements<SkipToken<R1>, G, Next, false>
						: PeekToken<R1> extends TokenKey<")">
							? readonly [SkipToken<R1>, Next]
							: readonly [
									R1,
									ErrorAt<FormatError<Errors["EXPECTED_CLOSE_PAREN"], []>, PeekToken<R1, "place">>,
								]
					: never
				: never
		: never

/**
 * The grouping-set facts of a whole GROUP BY as its meta carries them (`grouping_sets`): the keys missing from some
 * set (`nullable`, in the order written), and whether every group holds a row (`qualifying`, CORE-30).
 */
export type GroupingSetsMeta<Keys extends readonly ScalarExprAst[], Always, Qual extends boolean> = {
	nullable: NullableKeys<Keys, Always>
	qualifying: Qual
}

type NullableKeys<
	Keys extends readonly ScalarExprAst[],
	Always,
	Acc extends readonly ScalarExprAst[] = [],
> = Keys extends readonly [infer H extends ScalarExprAst, ...infer T extends readonly ScalarExprAst[]]
	? NullableKeys<T, Always, [H] extends [Always] ? Acc : [...Acc, H]>
	: Acc
