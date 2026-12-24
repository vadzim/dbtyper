import type { ComparisonClassesOf } from "../core/dialect.ts"
import type { NumberFactsOf } from "../core/dialect-lookup.ts"
import type { JsqlDatabaseShape, JsqlSelectStatementResult } from "../core/jsql-shapes.ts"
import type { ErrorAt, PeekToken, SkipToken } from "../lexer/parser-monad.ts"
import type { TokenKey } from "../lexer/sql-lexer.ts"
import type { ParserMonad } from "../lexer/parser-monad.ts"
import type { FormatError, Errors, DbtyperError, DbtyperErrorShape, WithPlaceOf } from "../dbtyper-error.ts"
import type { ExpressionParamsShape } from "./parse-expression-ast.ts"
import type { ScopeMap } from "./parser-scope.ts"
import type { SkipFailedExpression } from "./skip-statement.ts"
import type { ExpectedWordError } from "./unexpected-word.ts"
import type { MergeSetOperation } from "./set-operation-types.ts"
import type { ArmsHead, SourceRank, SourceStepped } from "../core/jsql-view-reads.ts"
import type { AddViewReads, MarksOf } from "./parse-select-user-types.ts"
import type { ParseParenEnclosedSelect } from "./parse-select-subquery.ts"
import type { ParseSelectArm } from "./parse-select.ts"
import type { SelectOutputNames, ParseSelectTrailingClauses } from "./parse-select-finish.ts"

type SetOperationKeyword<T> =
	T extends TokenKey<"union">
		? "UNION"
		: T extends TokenKey<"intersect">
			? "INTERSECT"
			: T extends TokenKey<"except">
				? "EXCEPT"
				: never

export type ParseSetOperationTail<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Left extends JsqlSelectStatementResult,
	Params extends ExpressionParamsShape,
	CteBase extends ScopeMap,
	OuterScope extends ScopeMap,
	Chained extends boolean = false,
> = [SetOperationKeyword<PeekToken<Tokens>>] extends [never]
	? Chained extends true
		? ParseCompoundTrailing<Tokens, Db, Left, Params>
		: [Tokens, Db, Left]
	: SkipToken<Tokens> extends infer R0 extends ParserMonad
		? PeekToken<R0> extends TokenKey<"all"> | TokenKey<"distinct">
			? SkipToken<R0> extends infer R1 extends ParserMonad
				? SetOperationArm<
						R1,
						Db,
						Left,
						Params,
						CteBase,
						OuterScope,
						SetOperationKeyword<PeekToken<Tokens>>,
						PeekToken<R0> extends TokenKey<"all"> ? true : false
					>
				: never
			: SetOperationArm<R0, Db, Left, Params, CteBase, OuterScope, SetOperationKeyword<PeekToken<Tokens>>, false>
		: never

/**
 * The right arm of a set operation (`Tokens` at its first word, after `ALL` / `DISTINCT`) merged with `Left`. A
 * column count or type mismatch points at that first word (ERR-14, #391: the second query; read on the error path only).
 */
type SetOperationArm<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Left extends JsqlSelectStatementResult,
	Params extends ExpressionParamsShape,
	CteBase extends ScopeMap,
	OuterScope extends ScopeMap,
	Op extends string,
	All extends boolean,
> =
	ParseSetOperationSelect<Tokens, Db & { positionalSelect: true }, Params, CteBase, OuterScope> extends [
		infer R extends ParserMonad,
		infer Right,
	]
		? Right extends DbtyperErrorShape
			? [R, Db, Right]
			: Right extends JsqlSelectStatementResult
				? MergeSetOperation<
						Left,
						Right,
						Op,
						ComparisonClassesOf<Db>,
						All,
						NumberFactsOf<Db>
					> extends infer Merged
					? Merged extends JsqlSelectStatementResult
						? ParseSetOperationTail<
								R,
								Db,
								// #210: a view reads the types of both arms; SQLT-84: and follows the first arm's names
								Merged &
									ArmReads<Left, Right> &
									ArmFollow<Left, Right> &
									SetArms<Left, Right, All extends true ? `${Op} ALL` : Op>,
								Params,
								CteBase,
								OuterScope,
								true
							>
						: [
								R,
								Db,
								Merged extends DbtyperErrorShape ? ErrorAt<Merged, PeekToken<Tokens, "place">> : Merged,
							]
					: never
				: never
		: never

/**
 * #422: what a recursive CTE's `UNION` keeps in a SQLite CREATE VIEW, like any set operation: what both arms read
 * (`user_types`, and `view_marks`, the marks of SQLT-86) and its arm list, so an ADD COLUMN under the anchor's `*` breaks the view.
 */
export type SetOperationViewParts<Left, Right, Op extends string> = ArmReads<Left, Right> & SetArms<Left, Right, Op>

/**
 * What a CREATE VIEW's select arms read, which a set operation's merged result keeps: the `user_types` (#207) of both,
 * which merge by intersection, and one union of their `view_marks` (SQLT-86, #428).
 */
type ArmReads<Left, Right> = ArmUserTypes<Left> &
	ArmUserTypes<Right> &
	(
		| SourceStepped<MarksOf<Left>, [SourceRank["arms"], ""]>
		| SourceStepped<MarksOf<Right>, [SourceRank["lastArm"], ""]> extends infer M // #431: SQLite reads the last arm first
		? [M] extends [never]
			? {}
			: { view_marks: M }
		: {})

type ArmUserTypes<Arm> = Arm extends { user_types: infer U } ? { user_types: U } : {}

/**
 * SQLT-84, #408: a set operation's output names are the first arm's, so its columns follow what the first arm's do;
 * a `*` column only where the other arm has a `*` column of the same table at that place (an ADD COLUMN then widens
 * both arms alike; else SQLite's arms no longer match, which dbtyper does not follow).
 */
type ArmFollow<Left, Right> = Left extends { follow: infer LF extends readonly unknown[] }
	? Right extends { follow: infer RF extends readonly unknown[] }
		? { follow: { [I in keyof LF]: ArmColumnFollow<LF[I], I extends keyof RF ? RF[I] : never> } }
		: {}
	: {}

/**
 * SQLT-86: the arm list of a SQLite view's set operation ({@link ArmStars} each, after the head with the operators,
 * `ArmsHead`), so an ALTER that widens one arm only makes the view unreadable (src/core/jsql-view-breaks.ts); only
 * where the arms have a `follow` (a SQLite CREATE VIEW).
 */
type SetArms<Left, Right, Op extends string> = Left extends { follow: unknown }
	? {
			arms: Left extends { arms: readonly [infer H extends string, ...infer A] }
				? [`${H}/${Op}`, ...A, ArmStars<Right>]
				: [`${ArmsHead}o${Op}`, ArmStars<Left>, ArmStars<Right>]
		}
	: {}

/** SQLT-86: the first arm of a select (`ArmStars`), which a column list over it must stay as wide as. */
export type FirstArm<Sel> = Sel extends { arms: readonly [unknown, infer F, ...unknown[]] } ? F : ArmStars<Sel>

/** SQLT-86: per output column of a select, the `schema.table` whose `*` gives it, else `""`. */
type ArmStars<Arm> = Arm extends { follow: infer F extends readonly unknown[] }
	? { [I in keyof F]: ArmStar<F[I]> }
	: Arm extends { order: infer O extends readonly string[] }
		? { [I in keyof O]: "" }
		: []

/**
 * #419: a column that follows nothing (`never`, a view's column read by name) is `""`; tested as written, `never`
 * passed `extends { star }` and gave `unknown`, a `*` of every table, which stopped every later ALTER of the chain
 * from breaking any view.
 */
type ArmStar<C> = [C] extends [never] ? "" : C extends { star: infer T } ? T : ""

type ArmColumnFollow<L, R> = L extends { star: infer T } ? (R extends { star: T } ? L : never) : L

/**
 * After the set operator keyword: optional `ALL` / `DISTINCT`, then `SELECT …`. Returns `[Tokens, Result | error]`.
 * The output names come from the first arm (CORE-8), so a later arm is matched by position like `INSERT … SELECT`
 * (#166): its unaliased expressions need no `AS` (SEL-7's 3402 is for the first arm only, #248).
 */
export type ParseSetOperationRightArm<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Params extends ExpressionParamsShape,
	CteBase extends ScopeMap,
	OuterScope extends ScopeMap,
> =
	PeekToken<Tokens> extends TokenKey<"all"> | TokenKey<"distinct">
		? SkipToken<Tokens> extends infer R0 extends ParserMonad
			? ParseSetOperationSelect<R0, Db & { positionalSelect: true }, Params, CteBase, OuterScope>
			: never
		: ParseSetOperationSelect<Tokens, Db & { positionalSelect: true }, Params, CteBase, OuterScope>

/**
 * `ORDER BY` / paging after the last arm of a set operation belong to the whole compound and see only its output
 * names (SEL-30, SEL-31, CORE-8; #160). Returns `[Tokens, Db, Result | error]`.
 */
export type ParseCompoundTrailing<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Res,
	Params extends ExpressionParamsShape,
> =
	ParseSelectTrailingClauses<Tokens, Db, {}, Params, SelectOutputNames<Res>, {}, "UNION/INTERSECT/EXCEPT"> extends [
		infer Rt extends ParserMonad,
		infer Te,
		...unknown[],
	]
		? Te extends DbtyperErrorShape
			? [Rt, Db, CompoundOrderByError<Te>]
			: [Rt, Db, AddViewReads<Res, Te>] // #428: what a subquery in its ORDER BY or paging reads
		: never

/** CORE-8: an ORDER BY term after a set operation that is not an output column gets its own code, not the generic 2300. */
type CompoundOrderByError<E> =
	E extends DbtyperError<Errors["UNKNOWN_COLUMN"]["code"], `Unknown column ${string} in ORDER BY`>
		? WithPlaceOf<E, FormatError<Errors["COMPOUND_ORDER_BY_NOT_AN_OUTPUT_COLUMN"], []>>
		: E

type ParseSetOperationSelect<
	R0 extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Params extends ExpressionParamsShape,
	CteBase extends ScopeMap,
	OuterScope extends ScopeMap,
> =
	PeekToken<R0> extends TokenKey<"(">
		? // #157: a parenthesised arm `UNION (SELECT …)`
			ParseParenEnclosedSelect<SkipToken<R0>, Db, Params, OuterScope, CteBase>
		: PeekToken<R0> extends TokenKey<"select">
			? SkipToken<R0> extends infer R1 extends ParserMonad
				? ParseSelectArm<R1, Db, Params, CteBase, OuterScope, false> extends [
						infer R extends ParserMonad,
						infer _Db2,
						infer Res,
					]
					? [R, Res]
					: never
				: never
			: // ERR-23: `union selct` names the word, with SELECT suggested
				SkipFailedExpression<
					R0,
					ExpectedWordError<
						PeekToken<R0>,
						PeekToken<R0, "place">,
						["select"],
						FormatError<Errors["EXPECTED_SELECT_AFTER_SET_OPERATOR"], []>
					>
				>

/**
 * #157, #247, #244: `(SELECT …) [UNION (SELECT …) …]` after its `(`, typed like the query without the parentheses; the text
 * after the query (`;`) is left to the caller. `[rest, db, result or error]`, like `ParseSelectExpression`.
 */
export type ParseParenQuery<
	Tokens extends ParserMonad,
	Db extends JsqlDatabaseShape,
	Params extends ExpressionParamsShape,
	CteBase extends ScopeMap = {},
> =
	ParseParenEnclosedSelect<Tokens, Db, Params, {}, CteBase> extends [infer R1 extends ParserMonad, infer Res]
		? Res extends DbtyperErrorShape
			? [R1, Db, Res]
			: Res extends JsqlSelectStatementResult
				? ParseSetOperationTail<R1, Db, Res, Params, CteBase, {}, true>
				: never
		: never
