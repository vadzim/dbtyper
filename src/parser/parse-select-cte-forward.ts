import type { JsqlDatabaseShape, JsqlSelectStatementResult } from "../core/jsql-shapes.ts"
import type { ParserMonad, PeekToken, SkipToken } from "../lexer/parser-monad.ts"
import type { TokenKey } from "../lexer/sql-lexer.ts"
import type { DbtyperErrorShape, Errors } from "../dbtyper-error.ts"
import type { ExpressionParamsShape } from "./parse-expression.ts"
import type { MergeScope, ScopeEntry, ScopeMap } from "./parser-scope.ts"
import type { SelectResultToCteScopeEntry } from "./parse-select-subquery.ts"
import type { ParseCteBody, ParseCteColumnList } from "./parse-select-cte.ts"

/**
 * SEL-45 (SQLite, the `forwardCtes` fact): a CTE whose body names a table that does not exist yet is put off (`at`: the
 * token after its name) and read again when the whole WITH list is known, so it may read a CTE further down.
 */
export type PendingCte = { at: ParserMonad; name: string; error: DbtyperErrorShape }

/** The error that puts a CTE off: an unknown table (2200). */
export type UnknownTableError = { __sql_parser_error_code__: Errors["UNKNOWN_TABLE"]["code"] }

/**
 * The CTEs put off, read again in rounds until a round adds none: the scope with all of them, or the first error of
 * the ones left (a circular reference stays 2200).
 */
export type ResolvePendingCtes<
	Pending extends readonly PendingCte[],
	Db extends JsqlDatabaseShape,
	Params extends ExpressionParamsShape,
	Acc extends ScopeMap,
	CteBase extends ScopeMap,
	Recursive extends boolean,
	Failed extends readonly PendingCte[] = [],
	Progress extends boolean = false,
> = Pending extends readonly [infer P extends PendingCte, ...infer Rest extends readonly PendingCte[]]
	? ReadPendingCte<P, Db, Params, MergeScope<Acc, CteBase>, Recursive> extends infer Entry
		? Entry extends ScopeEntry
			? ResolvePendingCtes<
					Rest,
					Db,
					Params,
					MergeScope<Record<P["name"], Entry>, Acc>,
					CteBase,
					Recursive,
					Failed,
					true
				>
			: ResolvePendingCtes<
					Rest,
					Db,
					Params,
					Acc,
					CteBase,
					Recursive,
					[...Failed, { at: P["at"]; name: P["name"]; error: Entry & DbtyperErrorShape }],
					Progress
				>
		: never
	: Failed extends readonly []
		? Acc
		: Progress extends true
			? ResolvePendingCtes<Failed, Db, Params, Acc, CteBase, Recursive>
			: Failed[0]["error"]

/** A CTE put off, read from the token after its name: its scope entry, or the error. */
type ReadPendingCte<
	P extends PendingCte,
	Db extends JsqlDatabaseShape,
	Params extends ExpressionParamsShape,
	Visible extends ScopeMap,
	Recursive extends boolean,
> =
	ParseCteColumnList<P["at"]> extends [infer R1 extends ParserMonad, infer Cols]
		? PeekToken<SkipToken<R1>> extends TokenKey<"(">
			? ParseCteBody<SkipToken<SkipToken<R1>>, Db, Params, P["name"], Cols, Visible, Recursive> extends [
					infer _R,
					infer SubOut,
				]
				? SubOut extends JsqlSelectStatementResult
					? SelectResultToCteScopeEntry<Db, SubOut>
					: SubOut
				: never
			: P["error"]
		: never
