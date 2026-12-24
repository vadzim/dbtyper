import type { JsqlDbOmitProps } from "../core/jsql-utils.ts"
import type { JsqlDatabaseShape, JsqlSelectStatementResult } from "../core/jsql-shapes.ts"
import type { ErrorAt, PeekToken, SkipToken } from "../lexer/parser-monad.ts"
import type { TokenIdent, TokenKey } from "../lexer/sql-lexer.ts"
import type { ParserMonad } from "../lexer/parser-monad.ts"
import type { FormatError, Errors, DbtyperErrorShape, TokenPlace, WithPlaceOf } from "../dbtyper-error.ts"
import type { ErrorLeadArgs } from "./error-message-args.ts"
import type { DbDialectOnlyError, DialectFact } from "../core/dialect.ts"
import type { ExpressionParamsShape } from "./parse-expression-ast.ts"
import type { ParseAlias } from "./parse-alias.ts"
import type { ParserRefErrorThirdSentinel } from "./parser-ref-error-third-sentinel.ts"
import type {
	CteDefsOnly,
	FoldedNames,
	FromItemsOnly,
	MergeScope,
	OutputOrder,
	OutputRelation,
	ScopeEntry,
	ScopeMap,
} from "./parser-scope.ts"
import type { BracketErrorOr, SkipFailedExpression } from "./skip-statement.ts"
import type { ParseSelectExpression } from "./parse-select.ts"
import type { EntryFollow } from "./parse-select-follow.ts"
import type { ReadsFields, SubqueryUserTypes } from "./parse-select-user-types.ts"
import type { SourceRank, SourcesStepped } from "../core/jsql-view-reads.ts"

/** A CTE definition: visible by name in FROM, but not itself a FROM item (see `FromItemsOnly`). */
export type SelectResultToCteScopeEntry<Db extends JsqlDatabaseShape, Res extends JsqlSelectStatementResult> = {
	schema: "__cte__"
	table: "__subquery__"
} & OutputRelation<Db, Res["returning"], OutputOrder<Res>> &
	ResUserTypes<Res> &
	ResFollow<Res> &
	(Res extends { noReturning: true } ? { noReturning: true } : {}) extends infer E extends ScopeEntry
	? E
	: never

/**
 * #207: the user types a CTE's or subquery's select reads (in a CREATE VIEW only, see `WithViewUserTypes`); SQLT-86,
 * #419: with the mark of its set operation's arms.
 */
type ResUserTypes<Res> = Res extends { arms: unknown }
	? ReadsFields<SubqueryUserTypes<Res>>
	: (Res extends { user_types: infer U } ? { user_types: U } : {}) &
			(Res extends { view_marks: infer M } ? { view_marks: M } : {})

/** SQLT-84, #408: what the columns of a CTE's or subquery's select follow (in a SQLite CREATE VIEW only), by name. */
type ResFollow<Res> = Res extends { follow: unknown; order: infer O extends readonly string[] }
	? EntryFollow<FoldedNames<O>, Res>
	: {}

/** A CTE read in FROM: a FROM item now, with the CTE's columns, spellings and order (#341: one object, not an intersection). */
export type CteAsFromEntry<E extends ScopeEntry> = {
	[
		P in keyof E & ("schema" | "table" | "columns" | "order" | "spelled" | "user_types" | "view_marks" | "follow")
	]: P extends "schema" ? "__subquery__" : E[P]
}

/** Row shape of a parsed inner `SELECT` used as a derived table in `FROM` / `JOIN`. */
type SelectResultToDerivedScopeEntry<Db extends JsqlDatabaseShape, Res extends JsqlSelectStatementResult> = {
	schema: "__subquery__"
	table: "__subquery__"
} & OutputRelation<Db, Res["returning"], OutputOrder<Res>> &
	ResUserTypes<Res> &
	ResFollow<Res>

/**
 * Helper: Consume closing `)` after subquery. Returns [Tokens, Result] or error. `Open`: `PeekToken<M, "stream">` at
 * the `(` when the caller has it (ERR-17: a `(` never closed is 1008 at it).
 */
export type ConsumeClosingParen<Tokens extends ParserMonad, Result, Open = null> =
	PeekToken<Tokens> extends TokenKey<")">
		? [SkipToken<Tokens>, Result]
		: Result extends JsqlSelectStatementResult
			? SkipFailedExpression<Tokens, BracketErrorOr<Open, CloseParenError<PeekToken<Tokens, "place">>>>
			: [Tokens, BracketErrorOr<Open, CloseParenError<PeekToken<Tokens, "place">>>]

/**
 * 4901 at the token where the `)` was expected (ERR-13), so that ERR-23 can read the word that caused it
 * (src/parser/unexpected-word.ts: `(select id from users wher id = 1)` is 1007 at `wher`). Error path only.
 */
type CloseParenError<At extends TokenPlace> = ErrorAt<
	FormatError<Errors["EXPECTED_CLOSE_PAREN_AFTER_SUBQUERY"], []>,
	At
>

/** Helper: Validate that a SELECT result has exactly one column (for scalar subqueries). */
type ValidateSingleColumn<Result extends JsqlSelectStatementResult> = Result["returning"] extends infer Cols
	? [keyof Cols] extends [infer K]
		? [K] extends [never] // #393: no column (`(select from t)`): `K extends string` would be `never`
			? FormatError<Errors["SCALAR_SUBQUERY_MUST_PROJECT_EXACTLY_ONE_COLUMN"], []>
			: K extends string
				? Result
				: FormatError<Errors["SCALAR_SUBQUERY_MUST_PROJECT_EXACTLY_ONE_COLUMN"], []>
		: FormatError<Errors["SCALAR_SUBQUERY_MUST_PROJECT_EXACTLY_ONE_COLUMN"], []>
	: never

/** SEL-19: the alias place of a derived table; the `unaliasedDerived` fact decides whether a missing alias is 1113. */
type DerivedAliasRow<Db extends JsqlDatabaseShape> = {
	ends: never
	bare: "allowed"
	verb: ""
	afterAs: FormatError<Errors["EXPECTED_ALIAS_NAME_AFTER_AS"], []>
	bad: DialectFact<Db, "unaliasedDerived"> extends true
		? null
		: FormatError<Errors["EXPECTED_ALIAS_AFTER_DERIVED_TABLE"], []>
	tail: never
	tailError: null
}

/**
 * SEL-19 (#417): the scope key of a derived table without alias. It starts with a space, so no unquoted name (and in practice no quoted one) matches it, and no
 * qualifier reaches it; `_` is appended
 * until it is free, so two unaliased derived tables both keep their columns (unqualified they clash as ambiguous).
 */
type HiddenDerivedKey<Scope extends ScopeMap, K extends string = " derived"> = K extends keyof Scope
	? HiddenDerivedKey<Scope, `${K}_`>
	: K

/** Helper: Parse alias after derived table and merge into scope. Returns [Tokens, null, Scope] or error. */
type ParseAliasAfterDerived<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	OuterScope extends ScopeMap,
	Result extends JsqlSelectStatementResult,
> =
	SelectResultToDerivedScopeEntry<Db, Result> extends infer Entry extends ScopeEntry
		? ParseAlias<Tokens, Db, DerivedAliasRow<Db>> extends [infer R extends ParserMonad, infer E, infer Alias]
			? E extends null
				? Alias extends string
					? [R, null, MergeScope<Record<Alias, Entry>, OuterScope>]
					: [R, null, MergeScope<Record<HiddenDerivedKey<OuterScope>, Entry>, OuterScope>]
				: [R, E, Alias]
			: never
		: never

/**
 * The query inside parentheses at its first word: `SELECT …`, or (#281) `WITH [RECURSIVE] … SELECT …`, which
 * PostgreSQL and SQLite both take wherever a parenthesized query stands, a derived table too (#372). `[rest, db,
 * result]` up to the `)`; `NotQuery` (1101, or 1102 for a derived table, SEL-19) when the word starts no query.
 */
type ParseInnerQuery<
	R1 extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Params extends ExpressionParamsShape,
	OuterScope extends ScopeMap,
	CteBase extends ScopeMap,
	/** SQLT-86, #431: where the query stands (a {@link SourceRank}), for the order of its sources. */
	Rank extends string,
	NotQuery extends DbtyperErrorShape = FormatError<Errors["EXPECTED_SELECT_IN_SUBQUERY"], []>,
> =
	// LIM-4: one query level more for the query's tokens; past the limit the stream ends with 5502
	SkipToken<R1, "enter query"> extends infer In extends ParserMonad
		? PeekToken<In> extends TokenKey<"select">
			? ParseInnerSelect<SkipToken<In>, Db, Params, OuterScope, CteBase, Rank, PeekToken<In>> extends [
					infer R2 extends ParserMonad,
					infer D2,
					infer Res,
				]
				? LeftQuery<R2, D2, Res>
				: never
			: PeekToken<In> extends TokenIdent<"with">
				? // reads the WITH list itself
					ParseInnerSelect<In, Db, Params, OuterScope, CteBase, Rank, PeekToken<In>> extends [
						infer R2 extends ParserMonad,
						infer D2,
						infer Res,
					]
					? LeftQuery<R2, D2, Res>
					: never
				: [In, Db, NotQuery]
		: never

/** A nested query's result `[R2, D2, Res]` with the stream back at the level around it (LIM-4). */
type LeftQuery<R2 extends ParserMonad, D2, Res> =
	SkipToken<R2, "leave query"> extends infer R3 extends ParserMonad ? [R3, D2, Res] : never

/** The query of {@link ParseInnerQuery}; `Tok`: its first word. */
type ParseInnerSelect<
	R1 extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Params extends ExpressionParamsShape,
	OuterScope extends ScopeMap,
	CteBase extends ScopeMap,
	Rank extends string,
	Tok,
> =
	ParseSelectExpression<R1, InnerDb<Db>, Params, OuterScope, CteBase> extends [
		infer R2 extends ParserMonad,
		infer D2,
		infer Res,
	]
		? [R2, D2, InnerSources<Res, Db, Rank, Tok>]
		: never

/** SQLT-84, #437: a nested query names no column of the view, so a repeated name there stays CORE-11's 3410. */
type InnerDb<Db extends JsqlDatabaseShape> = Db extends { viewOwnNames: true }
	? JsqlDbOmitProps<Db, "viewOwnNames">
	: Db

/** SQLT-86, #431: in a SQLite CREATE VIEW, the query's sources one level down, at its place (`Tok`, its first word). */
type InnerSources<Res, Db, Rank extends string, Tok> = Db extends { viewFrom: string }
	? Tok extends { from: infer F extends string }
		? Res extends JsqlSelectStatementResult
			? SourcesStepped<Res, [Rank, F]>
			: Res
		: Res
	: Res

/** Inner `( SELECT … FROM … [WHERE …] )` ending with `)`; multi-column allowed (`EXISTS`, CTE, `IN (SELECT …)`). */
export type ParseParenEnclosedSelect<
	R1 extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Params extends ExpressionParamsShape,
	OuterScope extends ScopeMap = {},
	CteBase extends ScopeMap = {},
> =
	ParseInnerQuery<R1, Db, Params, OuterScope, CteBase, SourceRank["expr"]> extends [
		infer R2 extends ParserMonad,
		infer _Db2 extends JsqlDatabaseShape,
		infer Result,
	]
		? Result extends DbtyperErrorShape
			? SkipFailedExpression<R2, Result>
			: Result extends JsqlSelectStatementResult
				? ConsumeClosingParen<R2, Result>
				: never
		: never

/** Scalar subquery: exactly one non-`*` projection. */
export type ParseParenScalarSelect<
	R1 extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Params extends ExpressionParamsShape,
	OuterScope extends ScopeMap = {},
> =
	ParseInnerQuery<R1, Db, Params, OuterScope, {}, SourceRank["expr"]> extends [
		infer R2 extends ParserMonad,
		infer _Db2 extends JsqlDatabaseShape,
		infer Result,
	]
		? Result extends DbtyperErrorShape
			? SkipFailedExpression<R2, Result>
			: Result extends JsqlSelectStatementResult
				? ValidateSingleColumn<Result> extends infer Validated
					? Validated extends DbtyperErrorShape
						? SkipFailedExpression<R2, ErrorAt<Validated, PeekToken<R1, "place">>> // ERR-14: at its first word
						: ConsumeClosingParen<R2, Validated>
					: never
				: never
		: never

/**
 * SEL-19: a derived table that names a FROM item before it (`join (select … u.id …) t` after `from users u`), or an
 * item of an enclosing query (inside a select-list subquery), gets 2307 with the reason and the way out: `JOIN LATERAL` where the dialect has it (PGT-37), else a JOIN or a correlated
 * subquery in the select list (SEL-35).
 */
type DerivedOuterColumnHint<
	E extends DbtyperErrorShape,
	Db extends JsqlDatabaseShape,
	OuterScope extends ScopeMap,
	Enclosing extends ScopeMap,
> =
	ErrorLeadArgs<E, Errors["UNKNOWN_QUALIFIED_COLUMN"]> extends [infer Q extends string, infer C extends string]
		? Q extends keyof FromItemsOnly<OuterScope> | keyof FromItemsOnly<Enclosing>
			? WithPlaceOf<
					E,
					FormatError<
						Errors["UNKNOWN_QUALIFIED_COLUMN"],
						[
							Q,
							C,
							DbDialectOnlyError<Db, "pg-lateral"> extends null
								? ". A derived table cannot see outer columns; use JOIN LATERAL or a JOIN"
								: ". A derived table cannot see outer columns; use a JOIN or a subquery in the select list",
						]
					>
				>
			: E
		: E

export type ParseParenDerivedSelect<
	R1 extends ParserMonad,
	Db extends JsqlDatabaseShape,
	OuterScope extends ScopeMap,
	Params extends ExpressionParamsShape,
	Lateral extends boolean = false,
	/** PGT-37: the enclosing queries' scope (marked outer): a LATERAL subquery sees it, a plain one gets the SEL-19 hint. */
	Enclosing extends ScopeMap = {},
	/** `PeekToken<M, "stream">` at the `(` (ERR-17), or `null`. */
	Open = null,
> =
	ParseInnerQuery<
		R1,
		Db,
		Params,
		Lateral extends true ? MergeScope<FromItemsOnly<OuterScope>, Enclosing> : {},
		CteDefsOnly<OuterScope>,
		SourceRank["from"],
		FormatError<Errors["EXPECTED_SELECT_IN_DERIVED_TABLE"], []>
	> extends [infer R2 extends ParserMonad, infer _Db2 extends JsqlDatabaseShape, infer Result]
		? Result extends DbtyperErrorShape
			? [
					R2,
					Lateral extends true ? Result : DerivedOuterColumnHint<Result, Db, OuterScope, Enclosing>,
					ParserRefErrorThirdSentinel,
				]
			: Result extends JsqlSelectStatementResult
				? ConsumeClosingParen<R2, Result, Open> extends [infer R3 extends ParserMonad, infer Validated]
					? Validated extends DbtyperErrorShape
						? [R3, Validated, ParserRefErrorThirdSentinel]
						: Validated extends JsqlSelectStatementResult
							? ParseAliasAfterDerived<R3, Db, OuterScope, Validated>
							: never
					: never
				: never
		: never
