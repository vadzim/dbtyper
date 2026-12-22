import type { JsqlDatabaseShape } from "../core/jsql-shapes.ts"
import type { ParserMonad } from "../lexer/parser-monad.ts"
import type { PeekToken, SkipToken } from "../lexer/parser-monad.ts"
import type { TokenKey } from "../lexer/sql-lexer.ts"
import type { FormatError, Errors, DbtyperErrorShape } from "../dbtyper-error.ts"
import type { ExpressionParamsShape } from "./parse-expression-ast.ts"
import type { ParserRefErrorThirdSentinel } from "./parser-ref-error-third-sentinel.ts"
import type { FromItemsOnly, MergeScope, ScopeMap } from "./parser-scope.ts"
import type { IsFromFunctionName, ParseFromTableRef } from "./parse-select-from.ts"
import type { JoinScopeOnly } from "./parse-select.ts"
import type { ParseJoinChain } from "./parse-select-join.ts"
import type { NarrowPair, NarrowScope } from "./narrow-not-null.ts"

/**
 * SEL-43 (PostgreSQL): a `,` item and the joins after it form one group; an explicit JOIN binds tighter than the
 * comma, so its ON sees the items of its own group only (an earlier item is 2307). The item itself is read in the
 * whole scope (a FROM function may read an earlier item: `from t, unnest(t.tags) x`). The group's scope then joins
 * the earlier items, none nullable.
 */
export type ParseCommaGroup<
	AfterComma extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape,
	Narrowed extends NarrowPair,
	Enclosing extends ScopeMap,
> =
	PeekToken<AfterComma> extends TokenKey<"lateral">
		? SkipToken<AfterComma> extends infer R1 extends ParserMonad
			? IsFromFunctionName<Db, PeekToken<R1>> extends true
				? ParseCommaGroupItem<R1, Db, Scope, Params, Narrowed, Enclosing> // PGT-53: a function is always LATERAL
				: CommaLateralError<R1>
			: never
		: ParseCommaGroupItem<AfterComma, Db, Scope, Params, Narrowed, Enclosing>

/** PGT-37: `, LATERAL (select …)` is not typed (product Non-goals): the comma-list error. */
type CommaLateralError<R extends ParserMonad> = [
	R,
	FormatError<Errors["EXPECTED_ALIAS_OR_JOIN_CLAUSE_AFTER_TABLE"], []>,
	ParserRefErrorThirdSentinel,
]

type ParseCommaGroupItem<
	AfterComma extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape,
	Narrowed extends NarrowPair,
	Enclosing extends ScopeMap,
> =
	ParseFromTableRef<AfterComma, Db, Scope, Params, Enclosing> extends [
		infer R0 extends ParserMonad,
		infer Mid,
		infer Third,
	]
		? Mid extends DbtyperErrorShape
			? [R0, Mid, ParserRefErrorThirdSentinel]
			: JoinScopeOnly<Third> extends infer WithItem extends ScopeMap
				? // `Omit` measured cheapest (#395): a flat `{ [K in Exclude<…>]: … }` cost +6 per comma, +12 for two
					ParseJoinChain<
						R0,
						Db,
						Omit<WithItem, keyof FromItemsOnly<Scope>>,
						Params,
						never,
						Enclosing
					> extends [infer R1 extends ParserMonad, infer Mid1, infer Group]
					? Mid1 extends DbtyperErrorShape
						? [R1, Mid1, ParserRefErrorThirdSentinel]
						: Group extends ScopeMap
							? [R1, null, MergeScope<Group, NarrowScope<Scope, Narrowed>>]
							: never
					: never
				: never
		: never
