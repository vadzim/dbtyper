import type { ApplyCteColumnList } from "./parse-select-cte.ts"
import type { ComparisonClassesOf } from "../core/dialect.ts"
import type { NumberFactsOf } from "../core/dialect-lookup.ts"
import type { JsqlDatabaseShape, JsqlSelectStatementResult } from "../core/jsql-shapes.ts"
import type { ErrorAt, PeekToken, SkipToken } from "../lexer/parser-monad.ts"
import type { TokenKey } from "../lexer/sql-lexer.ts"
import type { ParserMonad } from "../lexer/parser-monad.ts"
import type { FormatError, Errors, DbtyperErrorShape, TokenPlace } from "../dbtyper-error.ts"
import type { ExpressionParamsShape } from "./parse-expression-ast.ts"
import type { MergeScope, ScopeMap } from "./parser-scope.ts"
import type { DialectFact } from "../core/dialect.ts"
import type { SkipFailedExpression } from "./skip-statement.ts"
import type { SqlTypeShape } from "../core/sql-type-shape.ts"
import type { ParseInsert } from "./parse-insert.ts"
import type { ParseUpdate } from "./parse-update.ts"
import type { ParseDelete } from "./parse-delete.ts"
import type { ParseValuesBody } from "./parse-values-cte.ts"
import type { MergeSetOperation } from "./set-operation-types.ts"
import type {
	ConsumeClosingParen,
	ParseParenEnclosedSelect,
	SelectResultToCteScopeEntry,
} from "./parse-select-subquery.ts"
import type { ParseSelectArm } from "./parse-select.ts"
import type { ParseCompoundTrailing, ParseSetOperationRightArm, SetOperationViewParts } from "./parse-select-set-op.ts"

/** The body of one CTE (split from parse-select-cte.ts): SELECT, VALUES, recursive and data-modifying forms. */

/**
 * The parenthesised body of a CTE after `(`. A `WITH RECURSIVE` body may be `non-recursive UNION [ALL] recursive`:
 * the recursive arm sees the CTE under its own name with the non-recursive arm's columns (CORE-12).
 * Returns `[Tokens, Result | error]` after the closing `)`.
 */
/** A recursive CTE after its anchor `SELECT` (`Named`): `UNION [ALL] <recursive arm>`, then `)` (#235: nesting depth). */
type RecursiveCteAfterAnchor<
	Ra extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Params extends ExpressionParamsShape,
	CteName extends string,
	Visible extends ScopeMap,
	Named extends JsqlSelectStatementResult,
> =
	PeekToken<Ra> extends TokenKey<"union">
		? SkipToken<Ra> extends infer R0 extends ParserMonad
			? PeekToken<R0> extends TokenKey<"all" | "distinct">
				? RecursiveCteArm<
						SkipToken<R0>,
						Db,
						Params,
						CteName,
						Visible,
						Named,
						PeekToken<R0> extends TokenKey<"all"> ? true : false
					>
				: RecursiveCteArm<R0, Db, Params, CteName, Visible, Named, false>
			: never
		: ConsumeClosingParen<Ra, Named>

/** The recursive arm (`R1` at its first word, after `ALL` / `DISTINCT`), merged with the anchor `Named`. */
type RecursiveCteArm<
	R1 extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Params extends ExpressionParamsShape,
	CteName extends string,
	Visible extends ScopeMap,
	Named extends JsqlSelectStatementResult,
	All extends boolean,
> =
	ParseSetOperationRightArm<
		R1,
		Db,
		Params,
		MergeScope<Record<CteName, SelectResultToCteScopeEntry<Db, Named>>, Visible>,
		{}
	> extends [infer Rb extends ParserMonad, infer Res2]
		? RecursiveCteAfterUnion<Rb, Db, Params, Named, Res2, All, PeekToken<R1, "place">>
		: never

/** `ArmAt`: the first word of the recursive arm, where a column count or type mismatch points (ERR-14, #390, as #391 for set operations). */
type RecursiveCteAfterUnion<
	Rb extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Params extends ExpressionParamsShape,
	Named extends JsqlSelectStatementResult,
	Res2,
	All extends boolean,
	ArmAt extends TokenPlace,
> = Res2 extends DbtyperErrorShape
	? SkipFailedExpression<Rb, Res2>
	: Res2 extends JsqlSelectStatementResult
		? MergeSetOperation<Named, Res2, "UNION", ComparisonClassesOf<Db>, All, NumberFactsOf<Db>> extends infer Merged
			? Merged extends DbtyperErrorShape
				? SkipFailedExpression<Rb, ErrorAt<Merged, ArmAt>>
				: ParseCompoundTrailing<
							Rb,
							Db,
							Merged & SetOperationViewParts<Named, Res2, All extends true ? "UNION ALL" : "UNION">,
							Params
					  > extends [infer Rc extends ParserMonad, infer _Db3, infer Mt]
					? Mt extends DbtyperErrorShape
						? SkipFailedExpression<Rc, Mt>
						: ConsumeClosingParen<Rc, Mt>
					: never
			: never
		: never

export type ParseCteBody<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Params extends ExpressionParamsShape,
	CteName extends string,
	Cols,
	Visible extends ScopeMap,
	Recursive extends boolean,
> = Recursive extends true
	? PeekToken<Tokens> extends TokenKey<"select">
		? ParseSelectArm<SkipToken<Tokens>, Db, Params, Visible, {}> extends [
				infer Ra extends ParserMonad,
				infer _Db2,
				infer Res1,
			]
			? Res1 extends DbtyperErrorShape
				? SkipFailedExpression<Ra, Res1>
				: Res1 extends JsqlSelectStatementResult
					? ApplyCteColumnList<Res1, Cols, CteName> extends infer Named
						? Named extends DbtyperErrorShape
							? SkipFailedExpression<Ra, Named>
							: Named extends JsqlSelectStatementResult
								? RecursiveCteAfterAnchor<Ra, Db, Params, CteName, Visible, Named>
								: never
						: never
					: never
			: never
		: SkipFailedExpression<Tokens, FormatError<Errors["EXPECTED_SELECT_IN_SUBQUERY"], []>>
	: PeekToken<Tokens> extends TokenKey<"values">
		? // SEL-40: a VALUES body, columns `column1`, … unless the CTE names them
			ParseValuesBody<SkipToken<Tokens>, Db, Params> extends [infer Rv extends ParserMonad, infer Vals]
			? Vals extends DbtyperErrorShape
				? [Rv, Vals]
				: Vals extends JsqlSelectStatementResult
					? ApplyCteColumnList<Vals, Cols, CteName> extends infer Named
						? Named extends DbtyperErrorShape
							? SkipFailedExpression<Rv, Named>
							: ConsumeClosingParen<Rv, Named>
						: never
					: never
			: never
		: PeekToken<Tokens> extends TokenKey<"insert" | "update" | "delete">
			? DialectFact<Db, "dmlInCte"> extends true
				? ParseCteDml<Tokens, Db, Params, Cols, CteName>
				: SkipFailedExpression<Tokens, FormatError<Errors["EXPECTED_SELECT_IN_SUBQUERY"], []>>
			: ParseParenEnclosedSelect<Tokens, Db, Params, {}, Visible> extends [
						infer R4 extends ParserMonad,
						infer SubOut,
				  ]
				? SubOut extends JsqlSelectStatementResult
					? ApplyCteColumnList<SubOut, Cols, CteName> extends infer Named
						? Named extends DbtyperErrorShape
							? SkipFailedExpression<R4, Named>
							: [R4, Named]
						: never
					: [R4, SubOut]
				: never

/**
 * PGT-26: `WITH x AS (INSERT | UPDATE | DELETE … [RETURNING …])`: the statement is parsed by its own parser (it ends
 * at `)` instead of `;`); the CTE has the RETURNING columns, or none. Returns `[Tokens, Result | error]` after `)`.
 */
type ParseCteDml<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Params extends ExpressionParamsShape,
	Cols,
	CteName extends string,
> =
	PeekToken<Tokens> extends TokenKey<"insert">
		? ParseInsert<SkipToken<Tokens>, Db & { cteDml: true }, Params> extends [
				infer R1 extends ParserMonad,
				infer _Db2,
				infer Res,
			]
			? FinishCteDml<R1, Res, Cols, CteName>
			: never
		: PeekToken<Tokens> extends TokenKey<"update">
			? ParseUpdate<SkipToken<Tokens>, Db & { cteDml: true }, Params> extends [
					infer R1 extends ParserMonad,
					infer _Db2,
					infer Res,
				]
				? FinishCteDml<R1, Res, Cols, CteName>
				: never
			: ParseDelete<SkipToken<Tokens>, Db & { cteDml: true }, Params> extends [
						infer R1 extends ParserMonad,
						infer _Db2,
						infer Res,
				  ]
				? FinishCteDml<R1, Res, Cols, CteName>
				: never

/**
 * The RETURNING columns of the data-modifying CTE are its columns (none without RETURNING: the statement's parser then
 * gives `null` or its own result, #284); then `)`.
 */
type FinishCteDml<R1 extends ParserMonad, Res, Cols, CteName extends string> = Res extends DbtyperErrorShape
	? SkipFailedExpression<R1, Res>
	: ApplyCteColumnList<
				{
					kind: "select"
					returning: Res extends { returning: infer Ret extends Record<string, SqlTypeShape> } ? Ret : {}
				},
				Cols,
				CteName
		  > extends infer Named
		? Named extends DbtyperErrorShape
			? SkipFailedExpression<R1, Named>
			: ConsumeClosingParen<R1, Res extends { returning: object } ? Named : Named & { noReturning: true }> // PGT-26: reading it is 2200
		: never
