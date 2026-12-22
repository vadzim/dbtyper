import type {
	AstBinary,
	AstCmp,
	AstInList,
	AstInSubquery,
	AstNullTest,
	AstRow,
	AstScalarSubquery,
	ExprParseEnv,
	ScalarCmpOp,
	ScalarExprAst,
} from "./parse-expression-ast.ts"
import type { DialectFact } from "../core/dialect.ts"
import type { JsqlSelectStatementResult } from "../core/jsql-shapes.ts"
import type { DbtyperErrorShape, Errors, FormatError } from "../dbtyper-error.ts"
import type { ParserMonad, PeekToken, SkipToken } from "../lexer/parser-monad.ts"
import type { TokenKey } from "../lexer/sql-lexer.ts"
import type { SkipFailedExpressionWithEnv, UnclosedOr } from "./skip-statement.ts"
import type { ParseOrScalarUntyped } from "./parse-expression-bool.ts"
import type { NestedEnv } from "./parse-expression-paren.ts"

/**
 * {@link ParseRowItems} of the row whose `(` is at `Open` (`PeekToken<M, "stream">` at it): ERR-17, a `(` never
 * closed is 1008 at it.
 */
export type ParseRowItemsFrom<
	Tokens extends ParserMonad,
	Items extends readonly ScalarExprAst[],
	Env extends ExprParseEnv,
	Open,
> =
	ParseRowItems<Tokens, Items, Env> extends [infer R extends ParserMonad, infer Row, infer EnvR]
		? Row extends DbtyperErrorShape
			? [R, UnclosedOr<Open, Row>, EnvR]
			: [R, Row, EnvR]
		: never

/**
 * #252: a row value `(a, b, …)`: after `(a,` the other items up to `)`. The row is an AST node of its own that only the
 * row forms below read (a comparison, IN, IS [NOT] DISTINCT FROM, IS [NOT] NULL); anywhere else it resolves to 2607.
 */
type ParseRowItems<Tokens extends ParserMonad, Items extends readonly ScalarExprAst[], Env extends ExprParseEnv> =
	ParseOrScalarUntyped<Tokens, NestedEnv<Env>> extends [infer R1 extends ParserMonad, infer E, infer _Env1]
		? E extends DbtyperErrorShape
			? SkipFailedExpressionWithEnv<R1, E, Env>
			: E extends ScalarExprAst
				? PeekToken<R1> extends TokenKey<",">
					? ParseRowItems<SkipToken<R1>, readonly [...Items, E], Env>
					: PeekToken<R1> extends TokenKey<")">
						? [SkipToken<R1>, AstRow<readonly [...Items, E]>, Env]
						: SkipFailedExpressionWithEnv<R1, FormatError<Errors["EXPECTED_CLOSE_PAREN"], []>, Env>
				: never
		: never

/**
 * JSON-7: `ROW(a, b, …)` after `ROW`: the same node as `(a, b, …)`, also for one item and for none. Read only where an
 * expression is expected and `row` is a keyword, so no other query pays for it.
 */
export type ParseRowCtor<Tokens extends ParserMonad, Env extends ExprParseEnv> =
	PeekToken<Tokens> extends TokenKey<"(">
		? SkipToken<Tokens> extends infer R1 extends ParserMonad
			? PeekToken<R1> extends TokenKey<")">
				? [SkipToken<R1>, AstRow<readonly []>, Env]
				: ParseRowItemsFrom<R1, readonly [], Env, PeekToken<Tokens, "stream">>
			: never
		: SkipFailedExpressionWithEnv<Tokens, FormatError<Errors["UNEXPECTED_TOKEN"], ["ROW"]>, Env>

/**
 * The row forms are written with the existing nodes, one node per item pair, so typing, parameters, nullability and
 * narrowing need nothing new and every item is resolved once (#281). The nodes are the typing form, not the meaning:
 * `(a, b) < (c, d)` is `a < c OR (a = c AND b < d)` in PostgreSQL
 * (https://www.postgresql.org/docs/current/functions-comparisons.html#ROW-WISE-COMPARISON), typed here as
 * `a < c AND b < d`: the same pairs are compared, the result is NULL when an item is, and an ordering comparison
 * narrows nothing (CORE-24) either way.
 */
type Chain<Conn extends string, Nodes extends readonly unknown[]> = Nodes extends readonly [infer N1, ...infer NT]
	? NT extends readonly []
		? N1
		: AstBinary<Conn, N1, Chain<Conn, NT>>
	: never

/** `[R, Ast, Env]`, or the failed expression when `Ast` is an error. */
type Finish<R extends ParserMonad, Ast, Env extends ExprParseEnv> = Ast extends DbtyperErrorShape
	? SkipFailedExpressionWithEnv<R, Ast, Env>
	: [R, Ast, Env]

type LengthError<A extends number, B extends number> = FormatError<
	Errors["ROW_VALUES_DIFFER_IN_LENGTH"],
	[`${A}`, `${B}`]
>

/**
 * The items a row is compared with: another row's items, or one single-column select per column of a subquery
 * (`(a, b) = (SELECT x, y …)`, #281); `null` for anything else.
 */
type RowItemsOf<Rhs> =
	Rhs extends AstRow<infer Rs extends readonly ScalarExprAst[]>
		? Rs
		: Rhs extends AstScalarSubquery<infer Sel extends JsqlSelectStatementResult>
			? ScalarColumns<ColumnSelects<Sel>>
			: null

/** One select per output column of `Sel`, in position order (`order`, set by the select parser). */
type ColumnSelects<Sel extends JsqlSelectStatementResult> = Sel extends { order: infer O extends readonly string[] }
	? { [I in keyof O]: { kind: "select"; returning: { [K in O[I] & string]: Sel["returning"][K] } } }
	: readonly []

type ScalarColumns<Sels> = { [I in keyof Sels]: AstScalarSubquery<Sels[I]> }

/** The pairs `Op` makes of two item lists of one length. */
type CmpPairs<Op extends ScalarCmpOp, Ls, Rs, Acc extends readonly unknown[] = []> = [Ls, Rs] extends [
	readonly [infer L1, ...infer LT],
	readonly [infer R1, ...infer RT],
]
	? CmpPairs<Op, LT, RT, [...Acc, AstCmp<Op, L1, R1>]>
	: Acc

/**
 * `L op Rhs` after both operands: a comparison, or for a row against a row or a subquery the pairs PostgreSQL and SQLite
 * compare: `=` every pair equal (AND), `<>` some pair different (OR), `<` `<=` `>` `>=` see {@link Chain}.
 */
export type CmpOrRowCmp<
	R extends ParserMonad,
	Op extends ScalarCmpOp,
	L extends ScalarExprAst,
	Rhs,
	Env extends ExprParseEnv,
> =
	L extends AstRow<infer Ls extends readonly ScalarExprAst[]>
		? RowItemsOf<Rhs> extends infer Rs extends readonly unknown[]
			? Ls["length"] extends Rs["length"]
				? [R, Chain<Op extends "ne" ? "or" : "and", CmpPairs<Op, Ls, Rs>>, Env]
				: SkipFailedExpressionWithEnv<R, LengthError<Ls["length"], Rs["length"]>, Env>
			: [R, AstCmp<Op, L, Rhs>, Env]
		: [R, AstCmp<Op, L, Rhs>, Env]

/** `L IS [NOT] DISTINCT FROM Rhs`; two rows are compared pair by pair (every pair must be not distinct, #281). */
export type IsCmpOrRow<R extends ParserMonad, L extends ScalarExprAst, Rhs, Env extends ExprParseEnv> = [
	L,
	Rhs,
] extends [AstRow<infer Ls extends readonly ScalarExprAst[]>, AstRow<infer Rs extends readonly ScalarExprAst[]>]
	? Ls["length"] extends Rs["length"]
		? [R, Chain<"and", IsCmpPairs<Ls, Rs>>, Env]
		: SkipFailedExpressionWithEnv<R, LengthError<Ls["length"], Rs["length"]>, Env>
	: [R, AstBinary<"is_cmp", L, Rhs>, Env]

type IsCmpPairs<Ls, Rs, Acc extends readonly unknown[] = []> = [Ls, Rs] extends [
	readonly [infer L1, ...infer LT],
	readonly [infer R1, ...infer RT],
]
	? IsCmpPairs<LT, RT, [...Acc, AstBinary<"is_cmp", L1, R1>]>
	: Acc

/**
 * `L IS [NOT] NULL`. A row is NULL when every item is, and NOT NULL when no item is (PostgreSQL,
 * https://www.postgresql.org/docs/current/functions-comparison.html): one test per item, all of them (#281), so
 * `(a, b) IS NOT NULL` narrows both. Only where the dialect's `rowNullTest` fact allows it (SQLite: "row value
 * misused", 2607).
 */
export type NullTestOf<K extends "is_null" | "is_not_null", L extends ScalarExprAst, Env extends ExprParseEnv> =
	L extends AstRow<infer Ls extends readonly ScalarExprAst[]>
		? DialectFact<Env["db"], "rowNullTest"> extends true
			? Chain<"and", { [I in keyof Ls]: AstNullTest<K, Ls[I]> }>
			: AstNullTest<K, L>
		: AstNullTest<K, L>

/**
 * `L IN (…)`. For a row (#281): against a list of rows, one IN per item position over that position of every row;
 * against a subquery, one IN per column. Each item of `L` is resolved once.
 */
export type InOrRowIn<R extends ParserMonad, L extends ScalarExprAst, List, Env extends ExprParseEnv> =
	L extends AstRow<infer Ls extends readonly ScalarExprAst[]>
		? Finish<
				R,
				List extends JsqlSelectStatementResult
					? RowInSubquery<Ls, ColumnSelects<List>>
					: List extends readonly ScalarExprAst[]
						? RowInList<Ls, List>
						: never,
				Env
			>
		: List extends JsqlSelectStatementResult
			? [R, AstInSubquery<L, List>, Env]
			: [R, AstInList<L, List>, Env]

type RowInSubquery<
	Ls extends readonly ScalarExprAst[],
	Sels extends readonly unknown[],
> = Ls["length"] extends Sels["length"]
	? Chain<"and", { [I in keyof Ls]: AstInSubquery<Ls[I], Sels[I & keyof Sels]> }>
	: LengthError<Ls["length"], Sels["length"]>

type RowInList<Ls extends readonly ScalarExprAst[], Items extends readonly ScalarExprAst[]> =
	ListRowError<Ls["length"], Items> extends infer E extends DbtyperErrorShape
		? E
		: Chain<"and", { [I in keyof Ls]: AstInList<Ls[I], ItemColumn<Items, I>> }>

/** The first list item that is no row (2607) or a row of another length (2608); `null` when every item fits. */
type ListRowError<N extends number, Items> = Items extends readonly [infer H, ...infer T]
	? H extends AstRow<infer Rs extends readonly ScalarExprAst[]>
		? Rs["length"] extends N
			? ListRowError<N, T>
			: LengthError<N, Rs["length"]>
		: FormatError<Errors["ROW_VALUE_ONLY_IN_COMPARISON"], []>
	: null

type ItemColumn<Items extends readonly ScalarExprAst[], I> = {
	[J in keyof Items]: Items[J] extends AstRow<infer Rs extends readonly ScalarExprAst[]> ? Rs[I & keyof Rs] : never
}
