import type { AstBinary, AstLeaf, AstUnary } from "./parse-expression-ast.ts"
/**
 * The dynamic-query idioms (PARAM-20 … PARAM-25, EXPR-31, #221): parameter typing beyond the plain CORE-6 positions.
 *
 * - A NULL test makes a parameter nullable, also through a cast (PARAM-20).
 * - `coalesce(:p, fallback)` / `ifnull(:p, fallback)` with a non-null fallback makes `:p` nullable (PARAM-25).
 * - A parameter compared only with literals inside CASEs is the union of those literals (PARAM-24): its bound type is
 *   `{ type; arg: { literals: U }; nullable }`; each CASE widens it by one more round of the probe loop
 *   (src/core/param-probe.ts), and any other position strips the literals (`StripLiteralOperands`).
 * - In the PARAM-23 run (tracking probes), the column a parameter was compared with is kept on its type (`col`).
 */
import type { DialectFact } from "../core/dialect.ts"
import type { JsqlDatabaseShape } from "../core/jsql-shapes.ts"
import type { IsTrackedProbe, ParamProbeFound, ParamUnresolved, ProbeBinding, ProbeKeyOf } from "../core/param-probe.ts"
import type { SqlBoolean, SqlTypeShape } from "../core/sql-type-shape.ts"
import type { DbtyperErrorShape, Errors, FormatError } from "../dbtyper-error.ts"
import type { CatalogRow, IsPeerTypedRow } from "./function-catalog.ts"
import type { ExpressionParamsShape, ScalarExprAst } from "./parse-expression.ts"
import type { ScopeMap } from "./parser-scope.ts"
import type { LookupParam, LookupPositionalParam, ResolveExpressionAST } from "./resolve-expression.ts"

type ParamAst = { kind: "param"; name: string } | { kind: "positional-param"; index: number }

/** The key of a bare parameter AST: its name, or its 0-based index. */
type ParamKey<P> = P extends { kind: "param"; name: infer N extends string }
	? N
	: P extends { kind: "positional-param"; index: infer I extends number }
		? I
		: never

/** The type bound to a bare parameter AST in this round (a probe while none is bound). */
type ParamValue<P, Params extends ExpressionParamsShape> = P extends { kind: "param"; name: infer N extends string }
	? LookupParam<Params, N>
	: P extends { kind: "positional-param"; index: infer I extends number }
		? LookupPositionalParam<Params, I>
		: never

/** A bare parameter, or the parameter under a cast (`:p::int`, `CAST(:p AS int)`); `never` for anything else. */
type ParamUnderCast<E> = E extends ParamAst
	? E
	: E extends { kind: "pg_cast" | "sql_cast"; expr: infer I extends ParamAst }
		? I
		: never

type IsBound<V> = V extends SqlTypeShape
	? V["type"] extends "param-probe" | "param-unused" | "param-read-probe"
		? false
		: true
	: false

/** The nullable form of a bound parameter type, keeping its literals (`arg`) and its column (`col`). */
type NullableKeep<V extends SqlTypeShape> = V extends { col: infer C }
	? { type: V["type"]; arg: V["arg"]; nullable: true; col: C }
	: { type: V["type"]; arg: V["arg"]; nullable: true }

// --- PARAM-20: the NULL test ----------------------------------------------------------------------------------------

/**
 * CORE-6, PARAM-20: a parameter the SQL tests for NULL (`$1 IS NULL OR age > $1`) accepts `null`: once another
 * position has given it a type, the test makes that type nullable (one more round of the loop). Through a cast
 * (`:p::text IS NULL`) the parameter's own bound type counts, not the cast's. `V` is the test operand's type.
 */
export type NullTestedParam<
	Tested,
	V extends SqlTypeShape,
	Params extends ExpressionParamsShape,
> = Tested extends ParamAst
	? NullableParam<ParamKey<Tested>, V>
	: [ParamUnderCast<Tested>] extends [never]
		? SqlBoolean
		: ParamValue<ParamUnderCast<Tested>, Params> extends infer PV extends SqlTypeShape
			? NullableParam<ParamKey<ParamUnderCast<Tested>>, PV>
			: SqlBoolean

/** `x IS [NOT] NULL` (PARAM-20). */
export type ResolveNullTest<
	E extends ScalarExprAst,
	Db extends JsqlDatabaseShape,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape,
> =
	ResolveExpressionAST<E, Db, Scope, Params> extends infer V
		? V extends DbtyperErrorShape
			? V
			: V extends SqlTypeShape
				? NullTestedParam<E, V, Params>
				: never
		: never

/** The operand types `IS [NOT] TRUE|FALSE|UNKNOWN` takes (CORE-27): boolean, NULL, and a parameter (typed elsewhere). */
type TruthOperand = "boolean" | "null" | "unknown" | "param-probe" | "param-read-probe" | "param-unused"

/** CORE-27, EXPR-12: PostgreSQL `IS [NOT] TRUE|FALSE|UNKNOWN` (`Ri` has `truth`) of a non-boolean is 5002 / 5003; else `null`. */
export type TruthTestError<Ri, T> = Ri extends { truth: infer W }
	? T extends TruthOperand
		? null
		: W extends "is"
			? FormatError<Errors["EXPECTED_NULL_AFTER_IS"], []>
			: FormatError<Errors["EXPECTED_NULL_AFTER_IS_NOT"], []>
	: null

type NullableParam<Key extends string | number, V extends SqlTypeShape> = V["nullable"] extends true
	? SqlBoolean
	: IsBound<V> extends true
		? ParamProbeFound<Key, NullableKeep<V>>
		: SqlBoolean

// --- PARAM-25: coalesce / ifnull ------------------------------------------------------------------------------------

/** Whether some argument is not a parameter and resolves to a non-null type (the fallback of PARAM-25). */
type HasNonNullFallback<
	Args extends readonly unknown[],
	Db extends JsqlDatabaseShape,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape,
> = Args extends readonly [infer H, ...infer T]
	? [ParamUnderCast<H>] extends [never]
		? H extends ScalarExprAst
			? ResolveExpressionAST<H, Db, Scope, Params> extends { type: infer Ty; nullable: false }
				? Ty extends "null"
					? HasNonNullFallback<T, Db, Scope, Params>
					: true
				: HasNonNullFallback<T, Db, Scope, Params>
			: HasNonNullFallback<T, Db, Scope, Params>
		: HasNonNullFallback<T, Db, Scope, Params>
	: false

/** PARAM-25: `coalesce(:p, x)` / `ifnull(:p, x)`, `:p` bound non-null and `x` non-null: `:p` also accepts `null`. */
export type CoalesceNullableParam<
	Fn extends string,
	Args extends readonly unknown[],
	Db extends JsqlDatabaseShape,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape,
> = Fn extends "coalesce" | "ifnull"
	? Args extends readonly [infer First, ...infer Rest]
		? ParamUnderCast<First> extends infer P extends ParamAst
			? ParamValue<P, Params> extends infer V extends SqlTypeShape
				? V["nullable"] extends true
					? never
					: IsBound<V> extends true
						? HasNonNullFallback<Rest, Db, Scope, Params> extends true
							? ParamProbeFound<ParamKey<P>, NullableKeep<V>>
							: never
						: never
				: never
			: never
		: never
	: never

/**
 * CORE-6: an operand that is a peer-typed call of parameters only (`title = coalesce(:a, :b)`): every parameter
 * argument without a type takes the type of the other operand, `S` (PARAM-25 Check).
 */
export type PeerCallParamBindings<
	H,
	Db extends JsqlDatabaseShape,
	Params extends ExpressionParamsShape,
	S,
> = H extends {
	kind: "function_call"
	name: infer Fn extends string
	args: infer A extends readonly unknown[]
}
	? IsPeerTypedRow<CatalogRow<DialectFact<Db, "functionCatalog">, Lowercase<Fn>, A["length"]>> extends true
		? ArgProbeBindings<A, Params, S>
		: []
	: []

type ArgProbeBindings<
	A extends readonly unknown[],
	Params extends ExpressionParamsShape,
	S,
	Acc extends readonly ProbeBinding[] = [],
> = A extends readonly [infer H, ...infer T]
	? H extends ParamAst
		? ProbeKeyOf<ParamValue<H, Params>> extends infer K extends string | number
			? [K] extends [never]
				? ArgProbeBindings<T, Params, S, Acc>
				: S extends SqlTypeShape
					? ArgProbeBindings<T, Params, S, [...Acc, readonly [K, S]]>
					: Acc
			: Acc
		: []
	: Acc

// --- PARAM-23: the column a parameter is compared with ---------------------------------------------------------------

type ColumnText<C> = C extends { written: infer W extends string }
	? W extends ""
		? ColumnParts<C>
		: W
	: ColumnParts<C>
type ColumnParts<C> = C extends { parts: readonly [infer A extends string] }
	? A
	: C extends { parts: readonly [infer A extends string, infer B extends string] }
		? `${A}.${B}`
		: C extends { parts: readonly [infer A extends string, infer B extends string, infer D extends string] }
			? `${A}.${B}.${D}`
			: never

/** The first operand that is a column, as written (PARAM-23); `never` when there is none. */
type FirstColumn<Ops extends readonly unknown[]> = Ops extends readonly [infer H, ...infer T]
	? H extends { kind: "col" }
		? ColumnText<H>
		: FirstColumn<T>
	: never

/** A type a position gives a parameter, with the column of that position (`col`) when there is one. */
export type WithPeerColumn<S extends SqlTypeShape, Ops extends readonly unknown[]> = [FirstColumn<Ops>] extends [never]
	? S
	: { type: S["type"]; arg: S["arg"]; nullable: S["nullable"]; col: FirstColumn<Ops> }

/** `col IN (SELECT value FROM json_each(:ids))`: a parameter typed inside the subquery gets `col` (PARAM-23). */
export type WithListColumn<E, L, Params> = E extends {
	__param_probe__: { key: infer K extends string | number; type: infer S extends SqlTypeShape; more: infer M }
}
	? IsTrackedProbe<Params, K> extends true
		? S extends { col: string }
			? E
			: L extends { kind: "col" }
				? M extends readonly ProbeBinding[]
					? ParamProbeFound<K, WithPeerColumn<S, [L]>, M>
					: E
				: E
		: E
	: E

// --- PARAM-24, EXPR-31: literal unions inside CASE -------------------------------------------------------------------

/** The TS literal of a string or integer literal AST; `never` for anything else. */
type LiteralOf<A> = A extends { kind: "string"; value: infer V extends string }
	? A extends { blob: true }
		? never
		: V
	: A extends { kind: "number"; raw: infer R extends string }
		? R extends `${number}${"." | "e" | "E" | "x" | "X"}${string}`
			? never
			: R extends `${infer N extends number}`
				? N
				: never
		: never

type LitShape<T extends string, U, N extends boolean> = { type: T; arg: { literals: U }; nullable: N }
type LiteralsOf<V> = V extends { arg: { literals: infer U } } ? U : never

/** A bound type without its literals: the plain CORE-6 type. */
type StripLiterals<V extends SqlTypeShape> = { type: V["type"]; arg: null; nullable: V["nullable"] }

/**
 * `:p = 'a'` inside a CASE (PARAM-24): `ok` when the bound literal union already holds the literal, a probe that binds
 * or widens it, or `never` when this is no literal comparison (the plain CORE-6 rules apply).
 */
type CaseParamEq<P, Lit, Db extends JsqlDatabaseShape, Params extends ExpressionParamsShape> = P extends ParamAst
	? [LiteralOf<Lit>] extends [never]
		? never
		: Lit extends ScalarExprAst
			? ResolveExpressionAST<Lit, Db, {}, Params> extends infer LT extends SqlTypeShape
				? WidenLiterals<ParamKey<P>, ParamValue<P, Params>, LT["type"], LiteralOf<Lit>>
				: never
			: never
	: never

type WidenLiterals<K extends string | number, V, T extends string, U> = V extends {
	type: "param-probe"
}
	? ParamProbeFound<K, LitShape<T, U, false>>
	: V extends { type: T; arg: { literals: infer Old }; nullable: infer N extends boolean }
		? [U] extends [Old]
			? "ok"
			: ParamProbeFound<K, LitShape<T, Old | U, N>>
		: never

/**
 * A searched CASE's WHEN with each `:p = literal` (under AND / OR / NOT) checked by {@link CaseParamEq}: a probe to
 * bind, or the WHEN with the satisfied comparisons replaced by TRUE (so the plain rules never strip their literals).
 */
export type CaseWhenLiterals<W, Db extends JsqlDatabaseShape, Params extends ExpressionParamsShape> = W extends {
	kind: infer K extends "and" | "or"
	left: infer L
	right: infer R
}
	? CaseWhenLiterals<L, Db, Params> extends infer L2
		? L2 extends DbtyperErrorShape
			? L2
			: CaseWhenLiterals<R, Db, Params> extends infer R2
				? R2 extends DbtyperErrorShape
					? R2
					: AstBinary<K, L2, R2>
				: never
		: never
	: W extends { kind: "not"; inner: infer I }
		? CaseWhenLiterals<I, Db, Params> extends infer I2
			? I2 extends DbtyperErrorShape
				? I2
				: AstUnary<"not", I2>
			: never
		: W extends { kind: "cmp"; op: "eq"; left: infer L; right: infer R }
			? (L extends ParamAst ? CaseParamEq<L, R, Db, Params> : CaseParamEq<R, L, Db, Params>) extends infer Res
				? [Res] extends [never]
					? W
					: Res extends "ok"
						? AstLeaf<"true">
						: Res
				: never
			: W

/**
 * EXPR-31, PARAM-24: the parameter operand of a simple CASE. While unbound: the union of the WHEN literals (all
 * literals of one type), else the type of the first WHEN value that is no parameter (CORE-6), else CORE-7. Bound to a
 * literal union: widened by the WHEN literals, or stripped when a WHEN value is not a literal. `never`: go on as usual.
 */
export type CaseOperandParam<
	Disc,
	Arms extends readonly { when: ScalarExprAst; then: ScalarExprAst }[],
	Db extends JsqlDatabaseShape,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape,
> = Disc extends ParamAst
	? ParamValue<Disc, Params> extends infer V
		? V extends { type: "param-probe" }
			? ArmLiterals<Arms, Db, Params> extends readonly [infer T extends string, infer U]
				? ParamProbeFound<ParamKey<Disc>, LitShape<T, U, false>>
				: FirstTypedWhen<Arms, Db, Scope, Params> extends infer S
					? [S] extends [never]
						? ParamUnresolved<ParamKey<Disc>>
						: S extends SqlTypeShape
							? ParamProbeFound<ParamKey<Disc>, StripLiterals<S>>
							: S
					: never
			: V extends { type: infer T extends string; arg: { literals: infer Old } }
				? ArmLiterals<Arms, Db, Params> extends readonly [T, infer U]
					? [U] extends [Old]
						? never
						: ParamProbeFound<
								ParamKey<Disc>,
								LitShape<T, Old | U, V extends { nullable: true } ? true : false>
							>
					: V extends SqlTypeShape
						? ParamProbeFound<ParamKey<Disc>, StripLiterals<V>>
						: never
				: never
		: never
	: never

/** `[type, union]` when every WHEN value is a literal of one type, else `null`. */
type ArmLiterals<
	Arms extends readonly { when: ScalarExprAst }[],
	Db extends JsqlDatabaseShape,
	Params extends ExpressionParamsShape,
	Acc extends readonly [string, unknown] | null = null,
> = Arms extends readonly [{ when: infer W }, ...infer Rest extends readonly { when: ScalarExprAst }[]]
	? [LiteralOf<W>] extends [never]
		? null
		: W extends ScalarExprAst
			? ResolveExpressionAST<W, Db, {}, Params> extends { type: infer T extends string }
				? Acc extends readonly [infer T0, infer U0]
					? T extends T0
						? ArmLiterals<Rest, Db, Params, readonly [T, U0 | LiteralOf<W>]>
						: null
					: ArmLiterals<Rest, Db, Params, readonly [T, LiteralOf<W>]>
				: null
			: null
	: Acc

/** The type of the first WHEN value that is not a parameter (or its error); `never` when all are parameters. */
type FirstTypedWhen<
	Arms extends readonly { when: ScalarExprAst }[],
	Db extends JsqlDatabaseShape,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape,
> = Arms extends readonly [{ when: infer W }, ...infer Rest extends readonly { when: ScalarExprAst }[]]
	? W extends ParamAst
		? FirstTypedWhen<Rest, Db, Scope, Params>
		: W extends ScalarExprAst
			? ResolveExpressionAST<W, Db, Scope, Params>
			: never
	: never

/**
 * PARAM-24: a parameter bound to a literal union met in any other position (a comparison or a function argument
 * outside a CASE) takes the plain type, `never` when no operand is such a parameter.
 */
export type StripLiteralOperands<
	Ops extends readonly unknown[],
	Params extends ExpressionParamsShape,
> = Ops extends readonly [infer H, ...infer T]
	? (H extends { kind: "neg"; inner: infer I } ? I : H) extends infer P extends ParamAst
		? ParamValue<P, Params> extends infer V extends SqlTypeShape
			? [LiteralsOf<V>] extends [never]
				? StripLiteralOperands<T, Params>
				: ParamProbeFound<ParamKey<P>, StripLiterals<V>>
			: StripLiteralOperands<T, Params>
		: StripLiteralOperands<T, Params>
	: never
