import type { JsqlDatabaseShape, JsqlSelectStatementResult } from "../core/jsql-shapes.ts"
import type { ErrorAt, PeekToken, SkipToken } from "../lexer/parser-monad.ts"
import type { AsIdent, TokenEot, TokenIdent } from "../lexer/sql-lexer.ts"
import type { TokenKey } from "../lexer/sql-lexer.ts"
import type { ParserMonad } from "../lexer/parser-monad.ts"
import type { FormatError, Errors, DbtyperErrorShape, TokenPlace } from "../dbtyper-error.ts"
import type { ExpressionParamsShape } from "./parse-expression-ast.ts"
import type { MergeScope, ScopeEntry, ScopeMap } from "./parser-scope.ts"
import type { SkipFailedExpression, SkipFailedStatement } from "./skip-statement.ts"
import type { ParseInsert } from "./parse-insert.ts"
import type { ParseUpdate } from "./parse-update.ts"
import type { ParseDelete } from "./parse-delete.ts"
import type { RenameOutputColumns } from "./set-operation-types.ts"
import type { SelectResultToCteScopeEntry } from "./parse-select-subquery.ts"
import type { ParseCteBody } from "./parse-select-cte-body.ts"
import type { ParseSelectCompound } from "./parse-select.ts"
import type { AllUserTypes, SubqueryUserTypes } from "./parse-select-user-types.ts"
import type { FirstArm } from "./parse-select-set-op.ts"
import type { ArmsHead, ArmsMark } from "../core/jsql-view-reads.ts"

type ParseSelectWithCtesAfterSubquery<
	R4 extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Params extends ExpressionParamsShape,
	Acc extends ScopeMap,
	CteName extends string,
	SubOut extends JsqlSelectStatementResult,
	OuterScope extends ScopeMap,
	CteBase extends ScopeMap,
	Recursive extends boolean,
	Top extends boolean,
> =
	SelectResultToCteScopeEntry<Db, SubOut> extends infer Entry extends ScopeEntry
		? MergeScope<Record<CteName, Entry>, Acc> extends infer NextAcc
			? NextAcc extends ScopeMap
				? PeekToken<R4> extends TokenKey<",">
					? ParseSelectWithCtes<SkipToken<R4>, Db, Params, NextAcc, OuterScope, CteBase, Recursive, Top>
					: PeekToken<R4> extends TokenKey<"select">
						? Top extends true
							? ParseSelectCompound<
									SkipToken<R4>,
									Db,
									Params,
									MergeScope<NextAcc, CteBase>,
									OuterScope
								> extends [infer R5 extends ParserMonad, infer Db5 extends JsqlDatabaseShape, infer Res]
								? Res extends DbtyperErrorShape
									? [R5, Db5, Res]
									: PeekToken<R5> extends TokenKey<";"> | TokenEot
										? [SkipToken<R5>, Db5, Res]
										: SkipFailedStatement<
												R5,
												Db5,
												FormatError<Errors["EXPECTED_SEMICOLON"], ["SELECT"]>
											>
								: never
							: ParseSelectCompound<SkipToken<R4>, Db, Params, MergeScope<NextAcc, CteBase>, OuterScope>
						: Top extends true
							? ParseDmlAfterWith<R4, Db, Params, MergeScope<NextAcc, CteBase>>
							: SkipFailedStatement<R4, Db, FormatError<Errors["EXPECTED_SELECT_AFTER_WITH"], []>>
				: never
			: never
		: never

/**
 * DML-21: `WITH … INSERT | REPLACE | UPDATE | DELETE` (a statement, not a subquery): the statement's own parser, with
 * the CTEs as definitions visible by name (`Ctes`); the target is looked up in the schema only, never among them.
 */
type ParseDmlAfterWith<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Params extends ExpressionParamsShape,
	Ctes extends ScopeMap,
> =
	PeekToken<Tokens> extends TokenKey<"insert" | "replace">
		? ParseInsert<SkipToken<Tokens>, Db, Params, Ctes>
		: PeekToken<Tokens> extends TokenKey<"update">
			? ParseUpdate<SkipToken<Tokens>, Db, Params, Ctes>
			: PeekToken<Tokens> extends TokenKey<"delete">
				? ParseDelete<SkipToken<Tokens>, Db, Params, Ctes>
				: SkipFailedStatement<Tokens, Db, FormatError<Errors["EXPECTED_SELECT_AFTER_WITH"], []>>

/**
 * A statement that starts with `WITH` (at `WITH`): SELECT, then `;` (as `ParseSelectStatement`), or, DML-21,
 * INSERT / UPDATE / DELETE, which read their own `;`.
 */
export type ParseWithStatement<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Params extends ExpressionParamsShape,
> =
	SkipToken<Tokens> extends infer R1 extends ParserMonad
		? PeekToken<R1> extends TokenIdent<"recursive">
			? ParseSelectWithCtes<SkipToken<R1>, Db, Params, {}, {}, {}, true, true>
			: ParseSelectWithCtes<R1, Db, Params, {}, {}, {}, false, true>
		: never

/** Optional `(col, …)` after a CTE name. Returns `[Tokens, names | error]`. */
export type ParseCteColumnList<Tokens extends ParserMonad> =
	PeekToken<Tokens> extends TokenKey<"("> ? ParseParenNameList<SkipToken<Tokens>, []> : [Tokens, null]

/**
 * `name, …)` of a parenthesized name list: a CTE's column list (`List` "cte"), a `JOIN … USING (…)` list (#254,
 * "using") or the column aliases of a FROM function (PGT-53, "alias"); each list reports a missing name in its own
 * words (#281: a USING list said "Expected CTE name in WITH").
 */
export type ParseParenNameList<
	Tokens extends ParserMonad,
	Acc extends readonly string[],
	List extends "cte" | "using" | "alias" = "cte",
> =
	AsIdent<PeekToken<Tokens>> extends TokenIdent<infer N0 extends string>
		? // SQLite (SQLT-67): a listed CTE name is an output name, kept as written like an alias; in a USING list
			// (#254) the name as a column reference reads it (SQLT-27: folded in SQLite)
			(
				List extends "cte" ? (PeekToken<Tokens> extends { written: infer W extends string } ? W : N0) : N0
			) extends infer N extends string
			? SkipToken<Tokens> extends infer R1 extends ParserMonad
				? PeekToken<R1> extends TokenKey<",">
					? ParseParenNameList<SkipToken<R1>, [...Acc, N], List>
					: PeekToken<R1> extends TokenKey<")">
						? [SkipToken<R1>, [...Acc, N]]
						: SkipFailedExpression<R1, NameListError<List>>
				: never
			: never
		: SkipFailedExpression<Tokens, NameListError<List>>

type NameListError<List extends "cte" | "using" | "alias"> = List extends "cte"
	? FormatError<Errors["EXPECTED_CTE_NAME_IN_WITH"], []>
	: List extends "using"
		? FormatError<Errors["EXPECTED_COLUMN_NAME"], ["in JOIN … USING (…)"]>
		: FormatError<Errors["EXPECTED_COLUMN_NAME"], ["in the FROM alias"]>

/**
 * Apply the CTE column list (names by position); no list keeps the query's own names. In a CREATE VIEW the renamed
 * select keeps what it reads (`user_types`: #207's types, SQLT-86's marks; #422: without them a view's or CTE's column
 * list hid the columns it names from 3913); a CTE's (`Name`) also turns its set operation's arms into their mark, and
 * adds the mark of its column list over a `*` (SQLite: "table c has 3 values for 2 columns").
 */
export type ApplyCteColumnList<
	Res extends JsqlSelectStatementResult,
	Cols,
	Name extends string = "",
> = Cols extends readonly string[]
	? RenameOutputColumns<Res, Cols, Name> extends infer Named
		? Named extends DbtyperErrorShape
			? Named
			: (
						Name extends ""
							? AllUserTypes<Res>
							: | SubqueryUserTypes<Res>
								| (Res extends { follow: unknown }
										? ArmsMark<[`${ArmsHead}c${Name}`, { [I in keyof Cols]: "" }, FirstArm<Res>]>
										: never)
				  ) extends infer U extends string
				? [U] extends [never]
					? Named
					: Named & { user_types: { [K in U]: K } }
				: Named
		: never
	: Res

/**
 * One CTE after its name (`CteName`, read; `NameAt`, its place, where a column list of another length points: 3413,
 * ERR-14, #390): the column list, `AS (`, the body (#235: nesting depth).
 */
type ParseCteAfterName<
	R1 extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Params extends ExpressionParamsShape,
	Acc extends ScopeMap,
	OuterScope extends ScopeMap,
	CteBase extends ScopeMap,
	Recursive extends boolean,
	Top extends boolean,
	CteName extends string,
	NameAt extends TokenPlace,
> =
	ParseCteColumnList<R1> extends [infer R1b extends ParserMonad, infer Cols]
		? Cols extends DbtyperErrorShape
			? [R1b, Db, Cols]
			: PeekToken<R1b> extends TokenKey<"as">
				? SkipToken<R1b> extends infer R2 extends ParserMonad
					? ParseCteAfterAs<R2, Db, Params, Acc, OuterScope, CteBase, Recursive, Top, CteName, Cols, NameAt>
					: never
				: never
		: never

/**
 * SEL-47: after `AS`, the optional hint `MATERIALIZED` or `NOT MATERIALIZED` (both dialects) is skipped; it never
 * changes a type. Anything else stays for the `(` test (1116, also `AS NOT (`).
 */
type ParseCteAfterAs<
	R2 extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Params extends ExpressionParamsShape,
	Acc extends ScopeMap,
	OuterScope extends ScopeMap,
	CteBase extends ScopeMap,
	Recursive extends boolean,
	Top extends boolean,
	CteName extends string,
	Cols,
	NameAt extends TokenPlace,
> =
	AsIdent<PeekToken<R2>> extends TokenIdent<"materialized">
		? ParseCteOpen<SkipToken<R2>, Db, Params, Acc, OuterScope, CteBase, Recursive, Top, CteName, Cols, NameAt>
		: PeekToken<R2> extends TokenKey<"not">
			? SkipToken<R2> extends infer R3 extends ParserMonad
				? AsIdent<PeekToken<R3>> extends TokenIdent<"materialized">
					? ParseCteOpen<
							SkipToken<R3>,
							Db,
							Params,
							Acc,
							OuterScope,
							CteBase,
							Recursive,
							Top,
							CteName,
							Cols,
							NameAt
						>
					: SkipFailedExpression<
								R3,
								FormatError<Errors["EXPECTED_OPEN_PAREN_AFTER_AS_IN_WITH"], []>
						  > extends [infer Rest extends ParserMonad, infer Err]
						? [Rest, Db, Err]
						: never
				: never
			: ParseCteOpen<R2, Db, Params, Acc, OuterScope, CteBase, Recursive, Top, CteName, Cols, NameAt>

/** `(` and the body of a CTE (#235: nesting depth). */
type ParseCteOpen<
	R2 extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Params extends ExpressionParamsShape,
	Acc extends ScopeMap,
	OuterScope extends ScopeMap,
	CteBase extends ScopeMap,
	Recursive extends boolean,
	Top extends boolean,
	CteName extends string,
	Cols,
	NameAt extends TokenPlace,
> =
	PeekToken<R2> extends TokenKey<"(">
		? SkipToken<R2> extends infer R3 extends ParserMonad
			? ParseCteBody<R3, Db, Params, CteName, Cols, MergeScope<Acc, CteBase>, Recursive> extends [
					infer R4 extends ParserMonad,
					infer SubOut,
				]
				? SubOut extends DbtyperErrorShape
					? [
							R4,
							Db,
							SubOut["__sql_parser_error_code__"] extends Errors["CTE_COLUMN_LIST_MISMATCH"]["code"]
								? ErrorAt<SubOut, NameAt>
								: SubOut,
						]
					: SubOut extends JsqlSelectStatementResult
						? ParseSelectWithCtesAfterSubquery<
								R4,
								Db,
								Params,
								Acc,
								CteName,
								SubOut,
								OuterScope,
								CteBase,
								Recursive,
								Top
							>
						: never
				: never
			: never
		: SkipFailedExpression<R2, FormatError<Errors["EXPECTED_OPEN_PAREN_AFTER_AS_IN_WITH"], []>> extends [
					infer Rest extends ParserMonad,
					infer Err,
			  ]
			? [Rest, Db, Err]
			: never

export type ParseSelectWithCtes<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Params extends ExpressionParamsShape,
	Acc extends ScopeMap,
	OuterScope extends ScopeMap,
	CteBase extends ScopeMap,
	Recursive extends boolean,
	Top extends boolean = false,
> =
	PeekToken<Tokens> extends infer TokCteName
		? SkipToken<Tokens> extends infer R1 extends ParserMonad
			? AsIdent<TokCteName> extends TokenIdent<infer CteName extends string>
				? CteName extends keyof Acc
					? [
							R1,
							Db,
							ErrorAt<FormatError<Errors["DUPLICATE_WITH_CLAUSE_NAME"], []>, PeekToken<Tokens, "place">>,
						]
					: ParseCteAfterName<
							R1,
							Db,
							Params,
							Acc,
							OuterScope,
							CteBase,
							Recursive,
							Top,
							CteName,
							PeekToken<Tokens, "place">
						>
				: SkipFailedStatement<R1, Db, FormatError<Errors["EXPECTED_CTE_NAME_IN_WITH"], []>>
			: never
		: never
