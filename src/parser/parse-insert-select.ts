import type { JsqlDatabaseShape, JsqlSelectStatementResult, JsqlDataShape } from "../core/jsql-shapes.ts"
import type { PeekToken, SkipToken } from "../lexer/parser-monad.ts"
import type { TokenKey } from "../lexer/sql-lexer.ts"
import type { ParseParenQuery } from "./parse-select-set-op.ts"
import type { ParserMonad } from "../lexer/parser-monad.ts"
import type { FormatError, Errors, DbtyperErrorShape } from "../dbtyper-error.ts"
import type { CteDefsOnly, ScopeMap } from "./parser-scope.ts"
import type { ExpressionParamsShape } from "./parse-expression-ast.ts"
import type { ParseSelectExpression } from "./parse-select.ts"
import type { ParseInsertOptionalTail } from "./parse-insert-on-conflict.ts"
import type { JsqlDataGetColumnType } from "../core/jsql-utils.ts"
import type { SqlTypeShape } from "../core/sql-type-shape.ts"
import type { EnumAssignmentCheck, WithEnumCheck } from "./parse-enum-checks.ts"
import type { AssignmentFits } from "./parser-validate-mutation-value.ts"
import type { CollectParamProbes, ParamProbeFound, ProbeKeyOf } from "../core/param-probe.ts"
import type { JsonAssignmentCheck } from "../core/json-types.ts"

export type ParseInsertWithSelect<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape,
	Tbl extends JsqlDataShape,
	Sch extends string,
	Tab extends string,
	Cols extends readonly string[],
	InParen extends boolean = false,
> =
	// DML-21: the CTEs of a `WITH … INSERT … SELECT` are FROM items of the SELECT; the target table is not
	ParseInsertQuery<Tokens, Db & { positionalSelect: true }, Params, CteDefsOnly<Scope>, InParen> extends [
		infer RSelect extends ParserMonad,
		infer _Db2,
		infer SelectRes,
	]
		? SelectRes extends DbtyperErrorShape
			? [RSelect, Db, SelectRes]
			: SelectRes extends JsqlSelectStatementResult
				? ValidateInsertSelectColumns<Tbl, Cols, SelectRes, Db> extends infer ValidationRes
					? ValidationRes extends DbtyperErrorShape
						? [RSelect, Db, ValidationRes]
						: ValidationRes extends true
							? // DML-21: RETURNING and ON CONFLICT after the SELECT, as after VALUES
								ParseInsertOptionalTail<
									RSelect,
									Db,
									Scope,
									Params,
									Tbl,
									Sch,
									Tab,
									Cols,
									undefined,
									undefined
								>
							: never
					: never
				: never
		: never

/**
 * The query at `SELECT`, or at `(` of a parenthesized one (#244, typed as without the parentheses); `InParen`: already
 * after that `(` (#281: `INSERT INTO t (SELECT …)`).
 */
type ParseInsertQuery<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Params extends ExpressionParamsShape,
	CteBase extends ScopeMap,
	InParen extends boolean,
> = InParen extends true
	? ParseParenQuery<Tokens, Db, Params, CteBase>
	: PeekToken<Tokens> extends TokenKey<"(">
		? ParseParenQuery<SkipToken<Tokens>, Db, Params, CteBase>
		: ParseSelectExpression<SkipToken<Tokens>, Db, Params, {}, CteBase>

type ValidateInsertSelectColumns<
	Tbl extends JsqlDataShape,
	InsertCols extends readonly string[],
	SelectRes extends JsqlSelectStatementResult,
	Db,
> =
	ValidateInsertSelectColumnCount<InsertCols, SelectRes> extends infer CountCheck
		? CountCheck extends DbtyperErrorShape
			? CountCheck
			: ValidateInsertSelectColumnTypes<Tbl, InsertCols, SelectRes, InsertCols, Db>
		: never

/** The SELECT's output names in position order (`order`, set by the select parser); without it nothing is checked. */
type SelectOrder<SelectRes extends JsqlSelectStatementResult> = SelectRes extends {
	order: infer O extends readonly string[]
}
	? O
	: null

type ValidateInsertSelectColumnCount<
	InsertCols extends readonly string[],
	SelectRes extends JsqlSelectStatementResult,
> =
	SelectOrder<SelectRes> extends infer O extends readonly string[]
		? InsertCols["length"] extends O["length"]
			? true
			: FormatError<Errors["INSERT_SELECT_COLUMN_COUNT_MISMATCH"], []>
		: true

type ValidateInsertSelectColumnTypes<
	Tbl extends JsqlDataShape,
	InsertCols extends readonly string[],
	SelectRes extends JsqlSelectStatementResult,
	AllCols extends readonly string[],
	Db,
	Idx extends readonly unknown[] = [],
	Found = null,
> =
	SelectOrder<SelectRes> extends infer O extends readonly string[]
		? InsertCols extends readonly [infer Col extends string, ...infer RestCols extends readonly string[]]
			? O[Idx["length"]] extends infer SelName extends string
				? SelName extends keyof SelectRes["returning"]
					? SelectRes["returning"][SelName] extends infer SelectType extends SqlTypeShape
						? JsqlDataGetColumnType<Tbl, Col> extends infer InsertType extends SqlTypeShape
							? IsDirectParamItem<SelectRes, SelName, SelectType> extends true
								? // CORE-7 (CORE-Q10 A): a bare parameter item takes the type of its target column, as in VALUES
									ValidateInsertSelectColumnTypes<
										Tbl,
										RestCols,
										SelectRes,
										AllCols,
										Db,
										readonly [...Idx, 0],
										Found extends null
											? ParamProbeFound<ProbeKeyOf<SelectType>, InsertType>
											: CollectParamProbes<
													Found,
													ParamProbeFound<ProbeKeyOf<SelectType>, InsertType>
												>
									>
								: WithEnumCheck<
											EnumAssignmentCheck<Db, InsertType, LiteralAst<SelectRes, SelName>>,
											AssignmentFits<Db, SelectType, InsertType, LiteralAst<SelectRes, SelName>>
									  > extends infer Fit0
									? (
											Fit0 extends true
												? InsertType extends { arg: { declared: true } } // JSON-11: a declared JSON type
													? JsonAssignmentCheck<InsertType, SelectType, Col, true>
													: true
												: Fit0
										) extends infer Fit
										? Fit extends true
											? ValidateInsertSelectColumnTypes<
													Tbl,
													RestCols,
													SelectRes,
													AllCols,
													Db,
													readonly [...Idx, 0],
													Found
												>
											: Found extends null
												? Fit extends DbtyperErrorShape
													? Fit
													: FormatError<
															Errors["INSERT_SELECT_TYPE_MISMATCH_FOR_COLUMN"],
															[Col]
														>
												: Found
										: never
									: never
							: FormatError<Errors["UNKNOWN_COLUMN"], [Col, "INSERT"]>
						: FormatError<Errors["SELECT_RESULT_MISSING_COLUMN"], []>
					: FormatError<Errors["SELECT_RESULT_COLUMN_INDEX_OUT_OF_BOUNDS"], []>
				: FormatError<Errors["SELECT_RESULT_COLUMN_INDEX_OUT_OF_BOUNDS"], []>
			: Found extends null
				? true
				: Found
		: true

/**
 * CORE-7: the item `SelName` is a bare parameter of the SELECT that stands directly under the INSERT, still untyped
 * (`param_items`, recorded by the positional select; a derived table, a CTE or a set operation gives no such mark).
 */
type IsDirectParamItem<SelectRes, SelName extends string, SelectType> = SelectType extends { type: "param-probe" }
	? SelectRes extends { param_items: infer P }
		? SelName extends keyof P
			? true
			: false
		: false
	: false

/**
 * #243: the string literal a SELECT item of `INSERT … SELECT` is (`literal_asts`, recorded by the positional select),
 * so it goes into an enum column like a VALUES literal does (PGT-14); `null` for any other item (never `never`, which
 * would make the enum check vanish).
 */
type LiteralAst<SelectRes, SelName extends string> = SelectRes extends { literal_asts: infer A }
	? SelName extends keyof A
		? A[SelName]
		: null
	: null
