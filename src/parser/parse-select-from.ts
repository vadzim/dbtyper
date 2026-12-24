import type { DialectFact } from "../core/dialect.ts"
import type { JsqlDatabaseShape, JsqlDataShape } from "../core/jsql-shapes.ts"
import type { ErrorAt, ErrorAtName, PeekToken, SkipToken } from "../lexer/parser-monad.ts"
import type { TokenEot } from "../lexer/sql-lexer.ts"
import type { AsIdent, TokenIdent } from "../lexer/sql-lexer.ts"
import type { TokenKey } from "../lexer/sql-lexer.ts"
import type { ParserMonad } from "../lexer/parser-monad.ts"
import type { FormatError, Errors, DbtyperErrorShape } from "../dbtyper-error.ts"
import type { EmptyExpressionParams, ExpressionParamsShape } from "./parse-expression-ast.ts"
import type { ParseAlias } from "./parse-alias.ts"
import type { IndexNamesOf } from "./parse-index.ts"
import type { ParserRefErrorThirdSentinel } from "./parser-ref-error-third-sentinel.ts"
import type { BracketErrorOr } from "./skip-statement.ts"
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
import type { ParseItemThenJoins } from "./parse-select-join.ts"
import type { FromFunctionName, ParseFromFunction, TableFunctionName } from "./parse-select-from-function.ts"
import type { MissingQualifiedTableError, MissingTableError } from "./name-suggest.ts"
import type { BuiltinSchemaView } from "./builtin-schema.ts"
import type { JsqlViewUnreadable } from "../core/jsql-view-reads.ts"
import type { WithTableText } from "./parse-select-follow.ts"
import type { SourceRank, SourcesStepped } from "../core/jsql-view-reads.ts"

/**
 * One FROM item (a `,` item too: SEL-43, SQLT-72), as `[rest, error | null, scope]`. `, LATERAL (select …)` is
 * rejected by the comma reader before it gets here (PGT-37, `ParseCommaGroup`).
 */
export type ParseFromTableRef<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape = EmptyExpressionParams,
	/** PGT-37: the enclosing queries' scope (marked outer), seen by a LATERAL subquery. */
	Enclosing extends ScopeMap = {},
> =
	PeekToken<Tokens> extends infer Tok
		? SkipToken<Tokens> extends infer R1 extends ParserMonad
			? Tok extends TokenKey<"(">
				? ParseParenFromItem<R1, Db, Scope, Params, Enclosing, PeekToken<Tokens, "stream">>
				: Tok extends TokenKey<"lateral">
					? IsFromFunctionName<Db, PeekToken<R1>> extends true
						? ParseFromTableRef<R1, Db, Scope, Params, Enclosing> // PGT-53: a function is always LATERAL
						: ParseLateralDerived<R1, Db, Scope, Params, Enclosing>
					: AsIdent<Tok> extends TokenIdent<infer A extends string>
						? IsFromFunctionWord<Db, A> extends true
							? PeekToken<R1> extends TokenKey<"(">
								? ParseFromFunction<R1, A, Db, Scope, Params>
								: ParseFromTableAfterLeadingIdent<R1, Db, A, Scope, PeekToken<Tokens, "after">, Tok>
							: ParseFromTableAfterLeadingIdent<R1, Db, A, Scope, PeekToken<Tokens, "after">, Tok>
						: [
								R1,
								ErrorAt<
									FormatError<Errors["EXPECTED_TABLE_NAME_OR_OPEN_PAREN_IN_FROM"], []>,
									PeekToken<Tokens, "place">
								>,
								ParserRefErrorThirdSentinel,
							]
			: never
		: never

/** PGT-53: whether `Tok` names a set-returning or table-valued function (`f(` then parses as the call). */
export type IsFromFunctionName<Db, Tok> =
	AsIdent<Tok> extends TokenIdent<infer A extends string> ? IsFromFunctionWord<Db, A> : false

type IsFromFunctionWord<Db, A extends string> =
	Lowercase<A> extends FromFunctionName<Db> | TableFunctionName<Db> ? true : false

/**
 * PGT-53: the item after `RIGHT` / `FULL JOIN` (no LATERAL). A function call that reads the items before it is 1125,
 * as with LATERAL (PostgreSQL makes every function in FROM LATERAL): when the usual parse succeeds, the call is parsed
 * again without those items (only the CTEs and enclosing levels); when that fails, it read them. A failing item is
 * not probed (#372).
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
		? ParseFromTableRef<AfterJ, Db, Scope, Params, Enclosing> extends [
				infer R0 extends ParserMonad,
				infer E,
				infer Third,
			]
			? [E] extends [null]
				? PeekToken<AfterJ, "stream"> extends [infer Kept extends ParserMonad]
					? ParseFromTableRef<Kept, Db, WithoutFromItems<Scope>, Params, Enclosing> extends [
							infer _R extends ParserMonad,
							infer ProbeErr,
							infer _Probe,
						]
						? [ProbeErr] extends [DbtyperErrorShape]
							? [
									R0,
									FormatError<Errors["LATERAL_JOIN_TYPE_MUST_BE_INNER_OR_LEFT"], [Uppercase<Kind>]>,
									ParserRefErrorThirdSentinel,
								]
							: [R0, E, Third]
						: never
					: never
				: [R0, E, Third]
			: never
		: ParseFromTableRef<AfterJ, Db, Scope, Params, Enclosing>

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
		? ParseParenDerivedSelect<SkipToken<R1>, Db, Scope, Params, true, Enclosing, PeekToken<R1, "stream">>
		: [R1, FormatError<Errors["EXPECTED_TABLE_NAME_OR_OPEN_PAREN_IN_FROM"], []>, ParserRefErrorThirdSentinel]

/**
 * #283: after `(` in FROM, a parenthesized joined table (`(a JOIN b ON …)`, PostgreSQL's `'(' joined_table ')'`,
 * SQLite's `( join-clause )`) when a name or another `(` follows; else a derived table (`(SELECT …) alias`, 1102).
 * The group is parsed on its own (only the CTEs in scope), so a RIGHT/FULL join inside it does not touch the items
 * before the group; its items then join the scope like one item. `Open`: `PeekToken<M, "stream">` at the `(` (ERR-17:
 * a `(` never closed is 1008 at it).
 */
type ParseParenFromItem<
	R1 extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape,
	Enclosing extends ScopeMap,
	Open,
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
					: [
							R2,
							BracketErrorOr<Open, FormatError<Errors["EXPECTED_CLOSE_PAREN"], []>>,
							ParserRefErrorThirdSentinel,
						]
				: [R2, E, Inner]
			: never
		: ParseParenDerivedSelect<R1, Db, Scope, Params, false, Enclosing, Open>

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
> = ParseItemThenJoins<Tokens, Db, Scope, Params, never, Enclosing>

/** `NameAt`: the text after the leading name, where a lookup error points (#384, ERR-Q10 A). */
type ParseFromTableAfterLeadingIdent<
	R1 extends ParserMonad,
	Db extends JsqlDatabaseShape,
	A extends string,
	Scope extends ScopeMap,
	NameAt extends string,
	/** #426: the leading name's token (its `from`: where a SQLite view's text names the table). */
	Tok = unknown,
> =
	PeekToken<R1> extends TokenKey<".">
		? SkipToken<R1> extends infer R2 extends ParserMonad
			? PeekToken<R2> extends infer TokB
				? SkipToken<R2> extends infer R3 extends ParserMonad
					? AsIdent<TokB> extends TokenIdent<infer B extends string>
						? JsqlDbGetData<Db, A, B> extends infer Tbl extends JsqlDataShape
							? JsqlViewUnreadable<Db, Tbl, B> extends [infer V extends string, infer Why extends string]
								? [
										R3,
										ErrorAtName<FormatError<Errors["VIEW_CANNOT_BE_READ"], [V, Why]>, NameAt, 3>,
										ParserRefErrorThirdSentinel,
									]
								: ParseAliasAfterTable<R3, Db, A, B, Tbl, Scope, TokB>
							: BuiltinSchemaView<Db, A, B> extends infer View extends JsqlDataShape
								? ParseAliasAfterTable<R3, Db, A, B, View, Scope> // PGT-65
								: SystemTableOf<Db, B> extends infer Sys extends JsqlDataShape
									? [JsqlDbGetSchema<Db, A>] extends [null]
										? [
												R3,
												ErrorAtName<MissingQualifiedTableError<Db, A, B, "FROM">, NameAt, 3>,
												ParserRefErrorThirdSentinel,
											]
										: ParseAliasAfterTable<R3, Db, A, B, Sys, Scope>
									: [
											R3,
											ErrorAtName<MissingQualifiedTableError<Db, A, B, "FROM">, NameAt, 3>,
											ParserRefErrorThirdSentinel,
										]
						: [
								R3,
								FormatError<Errors["EXPECTED_TABLE_NAME"], ["after `.` in FROM"]>,
								ParserRefErrorThirdSentinel,
							]
					: never
				: never
			: never
		: // #421: only a CTE is read by its name from the scope; an earlier FROM item named `A` (`from t join t x`) is
			// not a definition, and `t x` reads the table again
			IsCteName<Scope, A> extends true
			? Scope[A & keyof Scope] extends { noReturning: true }
				? [
						R1,
						ErrorAtName<
							FormatError<
								Errors["UNKNOWN_TABLE"],
								[A, "FROM (WITH query does not have a RETURNING clause)"]
							>,
							NameAt
						>,
						ParserRefErrorThirdSentinel,
					]
				: ParseAliasAfterCTE<R1, Db, A, CteAsFromEntry<Scope[A & keyof Scope]>, Scope, Tok>
			: JsqlDbGetData<Db, UnqualifiedSchema<Db, A>, A> extends infer Tbl extends JsqlDataShape
				? JsqlViewUnreadable<Db, Tbl, A> extends [infer V extends string, infer Why extends string]
					? // SQLT-86: SQLite accepted an ALTER after which this view (or one it reads) no longer reads
						[
							R1,
							ErrorAtName<FormatError<Errors["VIEW_CANNOT_BE_READ"], [V, Why]>, NameAt>,
							ParserRefErrorThirdSentinel,
						]
					: ParseAliasAfterTable<R1, Db, UnqualifiedSchema<Db, A>, A, Tbl, Scope, Tok>
				: SystemTableOf<Db, A> extends infer Sys extends JsqlDataShape
					? ParseAliasAfterTable<R1, Db, UnqualifiedSchema<Db, A>, A, Sys, Scope>
					: [R1, ErrorAtName<MissingTableError<Db, A, "FROM">, NameAt>, ParserRefErrorThirdSentinel]

/** Whether `A` names a CTE of the scope (not an earlier FROM item). */
type IsCteName<Scope extends ScopeMap, A extends string> = A extends keyof Scope
	? Scope[A] extends { schema: "__cte__" }
		? true
		: false
	: false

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

/** The alias row of a FROM item that names a table or a CTE (MOD-2); only the error after a bad word differs. */
type FromNameAliasRow<Bad> = {
	ends: FromItemEndToken
	bare: "allowed"
	verb: ""
	afterAs: FormatError<Errors["EXPECTED_ALIAS_NAME_AFTER_AS"], []>
	bad: Bad
	tail: never
	tailError: null
}

type TableAliasRow = FromNameAliasRow<FormatError<Errors["EXPECTED_ALIAS_OR_JOIN_CLAUSE_AFTER_TABLE"], []>>

type CteAliasRow = FromNameAliasRow<FormatError<Errors["EXPECTED_ALIAS_AFTER_CTE"], []>>

type ParseAliasAfterCTE<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	CteName extends string,
	CteEntry extends ScopeEntry,
	Scope extends ScopeMap,
	/** SQLT-86, #431: the CTE name's token: SQLite reads the CTE's sources at this place. */
	Tok,
> =
	// SQLT-73: a CTE has no indexes, so `INDEXED BY` after it is 2221 (`NOT INDEXED` is fine)
	ParseAlias<Tokens, Db, CteAliasRow, { table: CteName; indexes: never }> extends [
		infer R extends ParserMonad,
		infer E,
		infer Alias,
	]
		? E extends null
			? [R, null, WithScopeEntry<Alias extends string ? Alias : CteName, CteAtName<Db, CteEntry, Tok>, Scope>]
			: [R, E, Alias]
		: never

/** SQLT-86, #431: in a SQLite CREATE VIEW, a CTE read in FROM with its sources at the place of its name `Tok`. */
type CteAtName<Db, E extends ScopeEntry, Tok> = Db extends { viewFrom: string }
	? Tok extends { from: infer F extends string }
		? SourcesStepped<E, [SourceRank["from"], F]> extends infer S extends ScopeEntry
			? S
			: E
		: E
	: E

type ParseAliasAfterTable<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Sch extends string,
	Tab extends string,
	Tbl extends JsqlDataShape,
	Scope extends ScopeMap,
	/** #426: the table name's token. */
	Tok = unknown,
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
					WithTableText<
						Scope,
						Alias extends string ? Alias : Tab,
						{ schema: Sch; table: Tab; columns: TableScopeColumns<Tbl> },
						Db,
						Alias,
						Tok
					>,
				]
			: [R, E, Alias]
		: never
