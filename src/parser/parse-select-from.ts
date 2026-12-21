import type { DialectFact } from "../core/dialect.ts"
import type { JsqlDatabaseShape, JsqlDataShape } from "../core/jsql-shapes.ts"
import type { PeekToken, SkipToken } from "../lexer/parser-monad.ts"
import type { TokenEot } from "../lexer/sql-lexer.ts"
import type { AsIdent, TokenIdent } from "../lexer/sql-lexer.ts"
import type { TokenKey } from "../lexer/sql-lexer.ts"
import type { ParserMonad } from "../lexer/parser-monad.ts"
import type { FormatError, Errors, DbtyperErrorShape } from "../dbtyper-error.ts"
import type { EmptyExpressionParams, ExpressionParamsShape } from "./parse-expression.ts"
import type { ParseAlias } from "./parse-alias.ts"
import type { IndexNamesOf } from "./parse-index.ts"
import type { ParserRefErrorThirdSentinel } from "./parser-ref-error-third-sentinel.ts"
import type {
	CteDefsOnly,
	FromItemsOnly,
	MergeScope,
	ScopeEntry,
	ScopeMap,
	TableScopeColumns,
	WithScopeEntry,
} from "./parser-scope.ts"
import type { JsqlDbGetData, JsqlDbGetSchema, UnqualifiedSchema } from "../core/jsql-utils.ts"
import type { CteAsFromEntry, ParseParenDerivedSelect } from "./parse-select-subquery.ts"
import type { JoinScopeOnly } from "./parse-select.ts"
import type { ParseJoinChain } from "./parse-select-join.ts"
import type { FromFunctionName, ParseFromFunction, TableFunctionName } from "./parse-select-from-function.ts"
import type { MissingQualifiedTableError } from "./name-suggest.ts"
import type { BuiltinSchemaView } from "./builtin-schema.ts"

/** One FROM item (a `,` item too: SEL-43, SQLT-72), as `[rest, error | null, scope]`. */
export type ParseFromTableRef<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape = EmptyExpressionParams,
	/** PGT-37: the item follows a `,` (SEL-43), where a LATERAL subquery is not typed (1115). */
	Comma extends boolean = false,
	/** PGT-37: the enclosing queries' scope (marked outer), seen by a LATERAL subquery. */
	Enclosing extends ScopeMap = {},
> =
	PeekToken<Tokens> extends infer Tok
		? SkipToken<Tokens> extends infer R1 extends ParserMonad
			? Tok extends TokenKey<"(">
				? ParseParenFromItem<R1, Db, Scope, Params, Enclosing>
				: Tok extends TokenKey<"lateral">
					? IsFromFunctionName<Db, PeekToken<R1>> extends true
						? ParseFromTableRef<R1, Db, Scope, Params, Comma, Enclosing> // PGT-53: a function is always LATERAL
						: Comma extends true
							? CommaLateralError<R1>
							: ParseLateralDerived<R1, Db, Scope, Params, Enclosing>
					: AsIdent<Tok> extends TokenIdent<infer A extends string>
						? Lowercase<A> extends FromFunctionName<Db> | TableFunctionName<Db>
							? PeekToken<R1> extends TokenKey<"(">
								? ParseFromFunction<R1, A, Db, Scope, Params>
								: ParseFromTableAfterLeadingIdent<R1, Db, A, Scope>
							: ParseFromTableAfterLeadingIdent<R1, Db, A, Scope>
						: [
								R1,
								FormatError<Errors["EXPECTED_TABLE_NAME_OR_OPEN_PAREN_IN_FROM"], []>,
								ParserRefErrorThirdSentinel,
							]
			: never
		: never

/** PGT-53: whether `Tok` names a set-returning or table-valued function (`f(` then parses as the call). */
type IsFromFunctionName<Db, Tok> =
	AsIdent<Tok> extends TokenIdent<infer A extends string>
		? Lowercase<A> extends FromFunctionName<Db> | TableFunctionName<Db>
			? true
			: false
		: false

/** PGT-37: `, LATERAL (select …)` is not typed (product Non-goals): the comma-list error. */
type CommaLateralError<R extends ParserMonad> = [
	R,
	FormatError<Errors["EXPECTED_ALIAS_OR_JOIN_CLAUSE_AFTER_TABLE"], []>,
	ParserRefErrorThirdSentinel,
]

/**
 * PGT-53: the item after `RIGHT` / `FULL JOIN` (no LATERAL). A function call that reads the items before it is 1125,
 * as with LATERAL (PostgreSQL makes every function in FROM LATERAL): it is first parsed without those items (only the
 * CTEs and enclosing levels), and when that fails but the usual parse succeeds, it read them.
 */
export type ParseRightJoinedItem<
	AfterJ extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape,
	Enclosing extends ScopeMap,
	Kind extends string,
> =
	IsFromFunctionName<Db, PeekToken<AfterJ>> extends true
		? PeekToken<AfterJ, "stream"> extends [infer Kept extends ParserMonad]
			? ParseFromTableRef<Kept, Db, WithoutFromItems<Scope>, Params, false, Enclosing> extends [
					infer _R extends ParserMonad,
					infer ProbeErr,
					infer _Probe,
				]
				? ParseFromTableRef<AfterJ, Db, Scope, Params, false, Enclosing> extends [
						infer R0 extends ParserMonad,
						infer E,
						infer Third,
					]
					? [ProbeErr, E] extends [DbtyperErrorShape, null]
						? [
								R0,
								FormatError<Errors["LATERAL_JOIN_TYPE_MUST_BE_INNER_OR_LEFT"], [Uppercase<Kind>]>,
								ParserRefErrorThirdSentinel,
							]
						: [R0, E, Third]
					: never
				: never
			: never
		: ParseFromTableRef<AfterJ, Db, Scope, Params, false, Enclosing>

/** The scope without this level's FROM items: CTE definitions and enclosing levels' entries stay (PGT-53). */
type WithoutFromItems<Scope extends ScopeMap> = {
	[
		K in keyof Scope as Scope[K]["schema"] extends "__cte__"
			? K
			: Scope[K] extends { outerDepth: unknown }
				? K
				: never
	]: Scope[K]
}

/**
 * PGT-37: `LATERAL (select …) alias` (the lexer rejects LATERAL on SQLite, SQLT-53): the subquery sees the FROM items
 * before it and the enclosing queries' scopes (`Enclosing`); a LATERAL function call is parsed as the function (PGT-53).
 */
type ParseLateralDerived<
	R1 extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape,
	Enclosing extends ScopeMap,
> =
	PeekToken<R1> extends TokenKey<"(">
		? ParseParenDerivedSelect<SkipToken<R1>, Db, Scope, Params, true, Enclosing>
		: [R1, FormatError<Errors["EXPECTED_TABLE_NAME_OR_OPEN_PAREN_IN_FROM"], []>, ParserRefErrorThirdSentinel]

/**
 * #283: after `(` in FROM, a parenthesized joined table (`(a JOIN b ON …)`, PostgreSQL's `'(' joined_table ')'`,
 * SQLite's `( join-clause )`) when a name or another `(` follows; else a derived table (`(SELECT …) alias`, 1102).
 * The group is parsed on its own (only the CTEs in scope), so a RIGHT/FULL join inside it does not touch the items
 * before the group; its items then join the scope like one item.
 */
type ParseParenFromItem<
	R1 extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape,
	Enclosing extends ScopeMap,
> =
	JoinGroupStart<PeekToken<R1>> extends true
		? ParseFromJoinScope<R1, Db, CteDefsOnly<Scope>, Params> extends [
				infer R2 extends ParserMonad,
				infer E,
				infer Inner,
			]
			? E extends null
				? PeekToken<R2> extends TokenKey<")">
					? Inner extends ScopeMap
						? [SkipToken<R2>, null, MergeScope<FromItemsOnly<Inner>, Scope>]
						: never
					: [R2, FormatError<Errors["EXPECTED_CLOSE_PAREN"], []>, ParserRefErrorThirdSentinel]
				: [R2, E, Inner]
			: never
		: ParseParenDerivedSelect<R1, Db, Scope, Params, false, Enclosing>

/** Words that start a query or statement, not a table: after `(` they stay the derived-table path (1102). */
type QueryStartWord = "with" | "select" | "values" | "table" | "insert" | "update" | "delete" | "merge" | "from"

type JoinGroupStart<Tok> =
	Tok extends TokenKey<"(">
		? true
		: AsIdent<Tok> extends TokenIdent<infer N extends string>
			? Lowercase<N> extends QueryStartWord
				? false
				: true
			: false

/** A FROM clause with joins as `[rest, error | null, scope]`; also the source list of `UPDATE … FROM` (SQLT-42). */
export type ParseFromJoinScope<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape = EmptyExpressionParams,
	/** PGT-37: the enclosing queries' scope (marked outer), seen by a LATERAL subquery. */
	Enclosing extends ScopeMap = {},
> =
	ParseFromTableRef<Tokens, Db, Scope, Params, false, Enclosing> extends [
		infer R0 extends ParserMonad,
		infer Mid,
		infer Third,
	]
		? Mid extends DbtyperErrorShape
			? Third extends ParserRefErrorThirdSentinel
				? [R0, Mid, ParserRefErrorThirdSentinel]
				: never
			: Mid extends null
				? [JoinScopeOnly<Third>] extends [never]
					? never
					: JoinScopeOnly<Third> extends ScopeMap
						? ParseJoinChain<R0, Db, JoinScopeOnly<Third>, Params, never, Enclosing>
						: never
				: never
		: never

type ParseFromTableAfterLeadingIdent<
	R1 extends ParserMonad,
	Db extends JsqlDatabaseShape,
	A extends string,
	Scope extends ScopeMap,
> =
	PeekToken<R1> extends TokenKey<".">
		? SkipToken<R1> extends infer R2 extends ParserMonad
			? PeekToken<R2> extends infer TokB
				? SkipToken<R2> extends infer R3 extends ParserMonad
					? AsIdent<TokB> extends TokenIdent<infer B extends string>
						? JsqlDbGetData<Db, A, B> extends infer Tbl extends JsqlDataShape
							? ParseAliasAfterTable<R3, Db, A, B, Tbl, Scope>
							: BuiltinSchemaView<Db, A, B> extends infer View extends JsqlDataShape
								? ParseAliasAfterTable<R3, Db, A, B, View, Scope> // PGT-65
								: SystemTableOf<Db, B> extends infer Sys extends JsqlDataShape
									? [JsqlDbGetSchema<Db, A>] extends [null]
										? [
												R3,
												MissingQualifiedTableError<Db, A, B, "FROM">,
												ParserRefErrorThirdSentinel,
											]
										: ParseAliasAfterTable<R3, Db, A, B, Sys, Scope>
									: [R3, MissingQualifiedTableError<Db, A, B, "FROM">, ParserRefErrorThirdSentinel]
						: [
								R3,
								FormatError<Errors["EXPECTED_TABLE_NAME"], ["after `.` in FROM"]>,
								ParserRefErrorThirdSentinel,
							]
					: never
				: never
			: never
		: A extends keyof Scope
			? Scope[A] extends { noReturning: true }
				? [
						R1,
						FormatError<Errors["UNKNOWN_TABLE"], [A, "FROM (WITH query does not have a RETURNING clause)"]>,
						ParserRefErrorThirdSentinel,
					]
				: ParseAliasAfterCTE<R1, Db, A, CteAsFromEntry<Scope[A]>, Scope>
			: JsqlDbGetData<Db, UnqualifiedSchema<Db, A>, A> extends infer Tbl extends JsqlDataShape
				? ParseAliasAfterTable<R1, Db, UnqualifiedSchema<Db, A>, A, Tbl, Scope>
				: SystemTableOf<Db, A> extends infer Sys extends JsqlDataShape
					? ParseAliasAfterTable<R1, Db, UnqualifiedSchema<Db, A>, A, Sys, Scope>
					: [R1, FormatError<Errors["UNKNOWN_TABLE"], [A, "FROM"]>, ParserRefErrorThirdSentinel]

/** #255: a built-in table of the dialect (`systemTables` fact) as a table shape, else `null`; matched case-insensitively. */
type SystemTableOf<Db, Name extends string> =
	Lowercase<Name> extends keyof DialectFact<Db, "systemTables">
		? {
				kind: "table"
				columns: DialectFact<Db, "systemTables">[Lowercase<Name> & keyof DialectFact<Db, "systemTables">]
			}
		: null

/** Tokens that end a FROM item without an alias (`,`: the join chain reads it, SQLT-72). */
export type FromItemEndToken =
	| TokenKey<",">
	| TokenKey<"returning">
	| TokenKey<"inner">
	| TokenKey<"left">
	| TokenKey<"right">
	| TokenKey<"full">
	| TokenKey<"cross">
	| TokenKey<"natural">
	| TokenKey<"join">
	| TokenKey<"on">
	| TokenKey<"using">
	| TokenKey<"where">
	| TokenKey<"order">
	| TokenKey<"limit">
	| TokenKey<"offset">
	| TokenKey<"fetch">
	| TokenKey<"group">
	| TokenKey<"having">
	| TokenKey<"window">
	| TokenKey<"union">
	| TokenKey<"intersect">
	| TokenKey<"except">
	| TokenIdent<"with"> // `WITH [NO] DATA` after a materialized view's query (PGT-20)
	| TokenIdent<"for"> // a locking clause (SEL-44)
	| TokenKey<")">
	| TokenKey<";">
	| TokenEot

type TableAliasRow = {
	ends: FromItemEndToken
	bare: "allowed"
	verb: ""
	afterAs: FormatError<Errors["EXPECTED_ALIAS_NAME_AFTER_AS"], []>
	bad: FormatError<Errors["EXPECTED_ALIAS_OR_JOIN_CLAUSE_AFTER_TABLE"], []>
	tail: never
	tailError: null
}

type CteAliasRow = {
	ends: FromItemEndToken
	bare: "allowed"
	verb: ""
	afterAs: FormatError<Errors["EXPECTED_ALIAS_NAME_AFTER_AS"], []>
	bad: FormatError<Errors["EXPECTED_ALIAS_AFTER_CTE"], []>
	tail: never
	tailError: null
}

type ParseAliasAfterCTE<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	CteName extends string,
	CteEntry extends ScopeEntry,
	Scope extends ScopeMap,
> =
	// SQLT-73: a CTE has no indexes, so `INDEXED BY` after it is 2221 (`NOT INDEXED` is fine)
	ParseAlias<Tokens, Db, CteAliasRow, { table: CteName; indexes: never }> extends [
		infer R extends ParserMonad,
		infer E,
		infer Alias,
	]
		? E extends null
			? [R, null, WithScopeEntry<Alias extends string ? Alias : CteName, CteEntry, Scope>]
			: [R, E, Alias]
		: never

type ParseAliasAfterTable<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Sch extends string,
	Tab extends string,
	Tbl extends JsqlDataShape,
	Scope extends ScopeMap,
> =
	ParseAlias<Tokens, Db, TableAliasRow, { table: Tab; indexes: IndexNamesOf<Tbl> }> extends [
		infer R extends ParserMonad,
		infer E,
		infer Alias,
	]
		? E extends null
			? [
					R,
					null,
					WithScopeEntry<
						Alias extends string ? Alias : Tab,
						{ schema: Sch; table: Tab; columns: TableScopeColumns<Tbl> },
						Scope
					>,
				]
			: [R, E, Alias]
		: never
