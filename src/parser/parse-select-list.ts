import type { JsqlDatabaseShape } from "../core/jsql-shapes.ts"
import type { PeekToken, SkipToken, SourceSpan, TokenEotWithDialectError } from "../lexer/parser-monad.ts"
import type { TokenParam } from "../lexer/sql-lexer.ts"
import type { AsIdent, TokenIdent } from "../lexer/sql-lexer.ts"
import type { TokenKey } from "../lexer/sql-lexer.ts"
import type { ParserMonad } from "../lexer/parser-monad.ts"
import type { FormatError, Errors, DbtyperErrorShape } from "../dbtyper-error.ts"
import type { AstLeaf, ExpressionParamsShape, ListEnvOf, ScalarExprAst } from "./parse-expression-ast.ts"
import type { ParseExpressionAST } from "./parse-expression.ts"
import type { ScopeMap } from "./parser-scope.ts"
import type { DialectFact } from "../core/dialect.ts"
import type { SkipFailedExpression } from "./skip-statement.ts"
import type { RawSelectItem, RawSelectParamItem } from "./parse-select.ts"
import type { NamePos } from "./parse-ident-chain.ts"

/** One select item, or `*`. */
type ParseStarOrItem<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Params extends ExpressionParamsShape,
	OuterScope extends ScopeMap,
> =
	PeekToken<Tokens> extends TokenKey<"*">
		? [SkipToken<Tokens>, AstLeaf<"star">]
		: ParseOneRawSelectItem<Tokens, Db, Params, OuterScope>

/**
 * The select list, one type-alias step per item: TypeScript allows 1,000 tail-recursive alias steps, so two aliases
 * per item stopped at 500 items, a 1,000-token `select 1, 1, …` (LIM-1, #464). Keep the comma handling inline.
 */
export type ParseRawSelectList<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Params extends ExpressionParamsShape,
	OuterScope extends ScopeMap = {},
	Acc extends readonly RawSelectItem[] = [],
> =
	PeekToken<Tokens> extends TokenKey<"from">
		? [Tokens, Acc]
		: ParseStarOrItem<Tokens, Db, Params, OuterScope> extends [infer AfterItem extends ParserMonad, infer It]
			? It extends DbtyperErrorShape
				? SkipFailedExpression<AfterItem, It>
				: It extends RawSelectItem
					? PeekToken<AfterItem> extends TokenKey<",">
						? SkipToken<AfterItem> extends infer R1 extends ParserMonad
							? PeekToken<R1> extends TokenKey<"from">
								? // `select id, from t`: an item is missing after the comma (#168)
									SkipFailedExpression<R1, FormatError<Errors["UNEXPECTED_TOKEN"], ["from"]>>
								: ParseRawSelectList<R1, Db, Params, OuterScope, [...Acc, It]>
							: never
						: [AfterItem, [...Acc, It]]
					: never
			: never

/** Select items as interface instances, for the reason given at `AstCol` (parse-expression-ast.ts, #231). */
interface RawExprItem<Ast> {
	kind: "expr"
	ast: Ast
}
interface RawExprItemAs<Ast, As> extends RawExprItem<Ast> {
	as: As
}
interface RawExprItemKey<Ast, Key> extends RawExprItem<Ast> {
	key: Key
}
/** SQLT-84, #426: in a SQLite CREATE VIEW, also the text from the item on, where its names are placed (`NamePos`). */
interface RawExprItemKeyAt<Ast, Key, At> extends RawExprItemKey<Ast, Key> {
	keyAt: At
}

type ParseOneRawSelectExprItem<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Params extends ExpressionParamsShape,
	OuterScope extends ScopeMap,
> =
	ParseExpressionAST<Tokens, ListEnvOf<Db, Params, OuterScope>> extends [
		infer RExpr extends ParserMonad,
		infer Out,
		infer _UpdatedEnv,
	]
		? Out extends DbtyperErrorShape
			? [RExpr, Out]
			: Out extends ScalarExprAst
				? (
						DialectFact<Db, "exprKeys"> extends "text"
							? SourceSpan<PeekToken<Tokens>, PeekToken<RExpr>>
							: ""
					) extends infer Text extends string
					? ParseOptionalAs<RExpr> extends [infer M2 extends ParserMonad, infer As]
						? As extends DbtyperErrorShape
							? [M2, As]
							: As extends string
								? [M2, RawExprItemAs<Out, As>]
								: Text extends ""
									? [M2, RawExprItem<Out>]
									: Out extends
												| { kind: "col" }
												| { kind: "qualified_table_star" }
												| { kind: "alias_table_star" }
										? [M2, RawExprItem<Out>]
										: // SQLT-67: the result key is the expression text as written
											NamePos<Db, PeekToken<Tokens>> extends infer At extends string
											? [M2, RawExprItemKeyAt<Out, Text, At>]
											: [M2, RawExprItemKey<Out, Text>]
						: never
					: never
				: never
		: never

type ParseOneRawSelectItem<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Params extends ExpressionParamsShape,
	OuterScope extends ScopeMap,
> =
	PeekToken<Tokens> extends TokenParam<string>
		? // parse a full expression (`:x + 1`); a bare `:x` stays a param item
			ParseOneRawSelectExprItem<Tokens, Db, Params, OuterScope> extends [infer M2 extends ParserMonad, infer It]
			? It extends {
					kind: "expr"
					ast: { kind: "param"; name: infer P extends string; at: infer At extends string | null }
					as?: infer As
				}
				? [M2, RawSelectParamItem<P, [As] extends [string] ? As : undefined, At>]
				: [M2, It]
			: never
		: PeekToken<Tokens> extends TokenEotWithDialectError
			? // the text ended at a lexer error (1001-1004): stop here, ApplyStatements reports that error (#116 item 25)
				[Tokens, FormatError<Errors["UNEXPECTED_TOKEN"], ["end of text"]>]
			: // anything else starts an expression: the expression parser says what may start one (and reports the rest)
				ParseOneRawSelectExprItem<Tokens, Db, Params, OuterScope>

/**
 * `[AS] alias` after a select item (SEL-2: the `AS` may be left out, as in both engines). Returns `[Tokens, name |
 * undefined | error]`: `AS` without a name is 1114 (#168). A bare word is an alias unless it is `WITH` (`WITH [NO] DATA`
 * after a materialized view's query, PGT-20).
 */
type ParseOptionalAs<Tokens extends ParserMonad> =
	PeekToken<Tokens> extends TokenKey<"as">
		? SkipToken<Tokens> extends infer R1 extends ParserMonad
			? AsIdent<PeekToken<R1>> extends TokenIdent<infer N extends string>
				? [SkipToken<R1>, AliasKey<PeekToken<R1>, N>]
				: [R1, FormatError<Errors["EXPECTED_ALIAS_NAME_AFTER_AS"], []>]
			: never
		: PeekToken<Tokens> extends TokenIdent<infer N extends string>
			? N extends "with"
				? [Tokens, undefined]
				: [SkipToken<Tokens>, AliasKey<PeekToken<Tokens>, N>]
			: [Tokens, undefined]

/** SQLT-67: a SQLite result key is the alias as written. */
type AliasKey<Tok, N extends string> = Tok extends { written: infer W extends string } ? W : N
