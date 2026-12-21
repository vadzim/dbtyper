import type { JsqlDatabaseShape } from "../core/jsql-shapes.ts"
import type { ParserMonad } from "../lexer/parser-monad.ts"
import type { DbtyperErrorShape } from "../dbtyper-error.ts"
import type { ExpressionParamsShape } from "./parse-expression.ts"
import type { ParserRefErrorThirdSentinel } from "./parser-ref-error-third-sentinel.ts"
import type { FromItemsOnly, MergeScope, ScopeMap } from "./parser-scope.ts"
import type { ParseFromTableRef } from "./parse-select-from.ts"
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
	ParseFromTableRef<AfterComma, Db, Scope, Params, true, Enclosing> extends [
		infer R0 extends ParserMonad,
		infer Mid,
		infer Third,
	]
		? Mid extends DbtyperErrorShape
			? [R0, Mid, ParserRefErrorThirdSentinel]
			: JoinScopeOnly<Third> extends infer WithItem extends ScopeMap
				? ParseJoinChain<R0, Db, Omit<WithItem, keyof FromItemsOnly<Scope>>, Params, never, Enclosing> extends [
						infer R1 extends ParserMonad,
						infer Mid1,
						infer Group,
					]
					? Mid1 extends DbtyperErrorShape
						? [R1, Mid1, ParserRefErrorThirdSentinel]
						: Group extends ScopeMap
							? [R1, null, MergeScope<Group, NarrowScope<Scope, Narrowed>>]
							: never
					: never
				: never
		: never
