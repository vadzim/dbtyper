import type { AffinityCommonType } from "../core/comparison-classes.ts"
import type { ComparisonClassesOf, DialectFact } from "../core/dialect.ts"
import type { JsqlDatabaseShape } from "../core/jsql-shapes.ts"
import type { MergeJsonArgs } from "../core/json-shape-union.ts"
import type { Nullable, SqlNull, SqlTypeShape } from "../core/sql-type-shape.ts"
import type { DbtyperErrorShape, Errors, FormatError } from "../dbtyper-error.ts"
import type { EnumComparisonCheck, WithEnumCheck } from "./parse-enum-checks.ts"
import type { EmptyExpressionParams, ExpressionParamsShape, ScalarExprAst } from "./parse-expression-ast.ts"
import type { ScopeMap } from "./parser-scope.ts"
import type { MergeComparison, SameComparisonClass } from "./resolve-expression-compare.ts"
import type { ResolveExpressionAST } from "./resolve-expression.ts"
import type { WiderNumeric } from "./common-numeric-type.ts"
import type { ConditionProbeOr, IsConditionType } from "./resolve-operators.ts"
import type { CaseOperandParam, CaseWhenLiterals } from "./resolve-expression-dynamic.ts"

/** Simple `CASE expr WHEN value` — each `value` must be `=`-compatible with `expr` (EXPR-31: 2513 instead of 2500). */
type ValidateCaseSimpleWhenMatch<
	Disc extends SqlTypeShape,
	WhenV extends SqlTypeShape,
	DiscAst = never,
	WhenAst = never,
	Classes = {},
> =
	MergeComparison<Disc, WhenV, DiscAst, WhenAst, Classes> extends infer M extends DbtyperErrorShape
		? M extends { __sql_parser_error_code__: Errors["INCOMPATIBLE_TYPES_IN_COMPARISON"]["code"] }
			? FormatError<Errors["INCOMPATIBLE_TYPES_IN_CASE_WHEN_VALUE"], []> // EXPR-31
			: M
		: true

/** The AST of the branch whose type the CASE has so far: the first one that is not a NULL literal (EXPR-20). */
type NextCaseAccAst<Acc extends SqlTypeShape | null, AccAst, TvAst> = Acc extends SqlTypeShape
	? Acc["type"] extends "null"
		? TvAst
		: [AccAst, TvAst] extends [{ kind: "string" }, { kind: "string" }]
			? AccAst | TvAst // #289: every string literal so far, so a later enum branch checks each against its labels
			: AccAst
	: TvAst

/** #289: the type of an untyped string literal (`Ast`) branch next to an enum branch is the enum (PostgreSQL). */
type CaseLiteralToEnum<W extends SqlTypeShape, Ast, Other extends SqlTypeShape> = Other["type"] extends "enum"
	? W["type"] extends "enum"
		? W
		: [Ast] extends [{ kind: "string" }]
			? Other
			: W
	: W

/** `Result`, or the first enum-label error among `Check` (a union when several literals were checked). */
type WithEnumChecks<Check, Result> = [Exclude<Check, true>] extends [never] ? Result : Exclude<Check, true>

type MergeCaseThenAccum<
	Acc extends SqlTypeShape | null,
	Tv extends SqlTypeShape,
	AccAst = never,
	TvAst = never,
	Classes = {},
	Db = never,
> = Acc extends null
	? Tv
	: Acc extends SqlTypeShape
		? Acc["type"] extends "null"
			? Tv["type"] extends "null"
				? SqlNull
				: Nullable<Tv>
			: Tv["type"] extends "null"
				? Nullable<Acc>
				: SameComparisonClass<Acc, Tv, AccAst, TvAst, Classes> extends true
					? CaseLiteralToEnum<
							[AffinityCommonType<Acc, Tv, Classes>] extends [never]
								? WiderNumeric<
										DialectFact<Db, "numericOrder">,
										Acc,
										Tv,
										DialectFact<Db, "numericChoices">
									> // #316: docs 10.5; CORE-21
								: AffinityCommonType<Acc, Tv, Classes>,
							AccAst,
							Tv
						> extends infer W0 extends SqlTypeShape
						? MergeJsonArgs<W0, Acc, Tv> extends infer W extends SqlTypeShape // JSON-8
							? WithEnumChecks<
									EnumComparisonCheck<Db, Acc, AccAst, Tv, TvAst>,
									Acc["nullable"] extends true
										? Nullable<W>
										: Tv["nullable"] extends true
											? Nullable<W>
											: W
								>
							: never
						: never
					: FormatError<Errors["INCOMPATIBLE_TYPES_IN_CASE"], []>
		: never

type ApplyCaseMissingElseNullability<E extends SqlTypeShape, MissingElse extends boolean> = MissingElse extends true
	? { type: E["type"]; arg: E["arg"]; nullable: true }
	: E

type ResolveCaseSearchedArms<
	Arms extends readonly { when: ScalarExprAst; then: ScalarExprAst }[],
	ElseB extends ScalarExprAst | null,
	Db extends JsqlDatabaseShape,
	Scope extends ScopeMap,
	Acc extends SqlTypeShape | null,
	AccAst,
	Params extends ExpressionParamsShape = EmptyExpressionParams,
> = Arms extends readonly [
	infer A extends { when: ScalarExprAst; then: ScalarExprAst },
	...infer Rest extends readonly { when: ScalarExprAst; then: ScalarExprAst }[],
]
	? (
			CaseWhenLiterals<A["when"], Db, Params> extends infer W2 // PARAM-24
				? W2 extends DbtyperErrorShape
					? W2
					: ResolveExpressionAST<W2, Db, Scope, Params>
				: never
		) extends infer Wv
		? Wv extends DbtyperErrorShape
			? Wv
			: Wv extends SqlTypeShape
				? IsConditionType<Db, Wv> extends true
					? ResolveExpressionAST<A["then"], Db, Scope, Params> extends infer Tv
						? Tv extends DbtyperErrorShape
							? Tv
							: Tv extends SqlTypeShape
								? MergeCaseThenAccum<
										Acc,
										Tv,
										AccAst,
										A["then"],
										ComparisonClassesOf<Db>,
										Db
									> extends infer Merged
									? Merged extends DbtyperErrorShape
										? Merged
										: Merged extends SqlTypeShape
											? ResolveCaseSearchedArms<
													Rest,
													ElseB,
													Db,
													Scope,
													Merged,
													NextCaseAccAst<Acc, AccAst, A["then"]>,
													Params
												>
											: never
									: never
								: never
						: never
					: ConditionProbeOr<Db, Wv, FormatError<Errors["CASE_WHEN_MUST_BE_BOOLEAN"], []>> // #164
				: FormatError<Errors["CASE_WHEN_MUST_BE_BOOLEAN"], []>
		: never
	: ElseB extends ScalarExprAst
		? ResolveExpressionAST<ElseB, Db, Scope, Params> extends infer Ev
			? Ev extends DbtyperErrorShape
				? Ev
				: Ev extends SqlTypeShape
					? MergeCaseThenAccum<Acc, Ev, AccAst, ElseB, ComparisonClassesOf<Db>, Db> extends infer F
						? F extends DbtyperErrorShape
							? F
							: F extends SqlTypeShape
								? ApplyCaseMissingElseNullability<F, false>
								: never
						: never
					: never
			: never
		: Acc extends SqlTypeShape
			? ApplyCaseMissingElseNullability<Acc, true>
			: never

export type ResolveCaseSearched<
	Arms extends readonly { when: ScalarExprAst; then: ScalarExprAst }[],
	ElseB extends ScalarExprAst | null,
	Db extends JsqlDatabaseShape,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape = EmptyExpressionParams,
> = ResolveCaseSearchedArms<Arms, ElseB, Db, Scope, null, never, Params>

/** The `THEN` of a simple-CASE arm whose `WHEN` matched (#235: split out of {@link ResolveCaseSimpleArms}, nesting depth). */
type ResolveCaseSimpleThen<
	A extends { when: ScalarExprAst; then: ScalarExprAst },
	Rest extends readonly { when: ScalarExprAst; then: ScalarExprAst }[],
	ElseB extends ScalarExprAst | null,
	Db extends JsqlDatabaseShape,
	Scope extends ScopeMap,
	Disc extends SqlTypeShape,
	DiscAst,
	Acc extends SqlTypeShape | null,
	AccAst,
	Params extends ExpressionParamsShape,
> =
	ResolveExpressionAST<A["then"], Db, Scope, Params> extends infer Tv
		? Tv extends DbtyperErrorShape
			? Tv
			: Tv extends SqlTypeShape
				? MergeCaseThenAccum<Acc, Tv, AccAst, A["then"], ComparisonClassesOf<Db>, Db> extends infer Merged
					? Merged extends DbtyperErrorShape
						? Merged
						: Merged extends SqlTypeShape
							? ResolveCaseSimpleArms<
									Rest,
									ElseB,
									Db,
									Scope,
									Disc,
									DiscAst,
									Merged,
									NextCaseAccAst<Acc, AccAst, A["then"]>,
									Params
								>
							: never
					: never
				: never
		: never

type ResolveCaseSimpleArms<
	Arms extends readonly { when: ScalarExprAst; then: ScalarExprAst }[],
	ElseB extends ScalarExprAst | null,
	Db extends JsqlDatabaseShape,
	Scope extends ScopeMap,
	Disc extends SqlTypeShape,
	DiscAst,
	Acc extends SqlTypeShape | null,
	AccAst,
	Params extends ExpressionParamsShape = EmptyExpressionParams,
> = Arms extends readonly [
	infer A extends { when: ScalarExprAst; then: ScalarExprAst },
	...infer Rest extends readonly { when: ScalarExprAst; then: ScalarExprAst }[],
]
	? ResolveExpressionAST<A["when"], Db, Scope, Params> extends infer Wv
		? Wv extends DbtyperErrorShape
			? Wv
			: Wv extends SqlTypeShape
				? WithEnumCheck<
						EnumComparisonCheck<Db, Disc, DiscAst, Wv, A["when"]>,
						ValidateCaseSimpleWhenMatch<Disc, Wv, DiscAst, A["when"], ComparisonClassesOf<Db>>
					> extends infer Match
					? Match extends DbtyperErrorShape
						? Match
						: Match extends true
							? ResolveCaseSimpleThen<A, Rest, ElseB, Db, Scope, Disc, DiscAst, Acc, AccAst, Params>
							: never
					: never
				: never
		: never
	: ElseB extends ScalarExprAst
		? ResolveExpressionAST<ElseB, Db, Scope, Params> extends infer Ev
			? Ev extends DbtyperErrorShape
				? Ev
				: Ev extends SqlTypeShape
					? MergeCaseThenAccum<Acc, Ev, AccAst, ElseB, ComparisonClassesOf<Db>, Db> extends infer F
						? F extends DbtyperErrorShape
							? F
							: F extends SqlTypeShape
								? ApplyCaseMissingElseNullability<F, false>
								: never
						: never
					: never
			: never
		: Acc extends SqlTypeShape
			? ApplyCaseMissingElseNullability<Acc, true>
			: never

export type ResolveCaseSimple<
	DiscAst extends ScalarExprAst,
	Arms extends readonly { when: ScalarExprAst; then: ScalarExprAst }[],
	ElseB extends ScalarExprAst | null,
	Db extends JsqlDatabaseShape,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape = EmptyExpressionParams,
> =
	CaseOperandParam<DiscAst, Arms, Db, Scope, Params> extends infer Probe // EXPR-31, PARAM-24
		? [Probe] extends [never]
			? ResolveExpressionAST<DiscAst, Db, Scope, Params> extends infer Dv
				? Dv extends DbtyperErrorShape
					? Dv
					: Dv extends SqlTypeShape
						? ResolveCaseSimpleArms<Arms, ElseB, Db, Scope, Dv, DiscAst, null, never, Params>
						: never
				: never
			: Probe
		: never

/** Per-element check for `expr IN (…)` (same class rules as `=`, but `NULL` list elements are rejected). */
