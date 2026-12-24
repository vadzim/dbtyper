import type { SqlComparisonClass } from "../core/comparison-classes.ts"
import type { DialectFact } from "../core/dialect.ts"
import type { ParamProbeFound, ParamUnresolved } from "../core/param-probe.ts"
import type { Nullable, SqlType, SqlTypeShape } from "../core/sql-type-shape.ts"
import type { ExtensionNameError } from "../core/dialect-extensions.ts"
import type { DbtyperErrorShape, Errors, FormatError } from "../dbtyper-error.ts"

/**
 * PGT-60, PGT-61 (#377): an operator typed by its operands, from the dialect's `operandRules` fact
 * (postgres-operand-rules.ts). `never` when the operator has no rule that decides (the caller then reads the
 * operator's `operatorRows` rule); else the result type, a parameter probe, or `dbtyper:3661` for a strict operator.
 * CORE-2: the result is nullable when an operand is.
 */
export type TypedOperator<
	Db,
	Op extends string,
	Lv extends SqlTypeShape,
	Rv extends SqlTypeShape,
> = Op extends keyof DialectFact<Db, "operandRules">
	? ExtensionNameError<Db, Op, "operator"> extends infer ExtErr extends DbtyperErrorShape
		? ExtErr // PGT-55: a pgvector operator before CREATE EXTENSION vector
		: TypedByRows<Db, Op, Lv, Rv>
	: never

type TypedByRows<
	Db,
	Op extends string,
	Lv extends SqlTypeShape,
	Rv extends SqlTypeShape,
> = Op extends keyof DialectFact<Db, "operandRules">
	? DialectFact<Db, "operandRules">[Op] extends { strict: infer S; rows: infer Rows extends readonly Row[] }
		? Lv extends { type: "param-probe"; arg: infer K extends string | number }
			? ProbeLeft<Rows, Rv, K, S>
			: Rv extends { type: "param-probe"; arg: infer K extends string | number }
				? ProbeRight<Rows, Lv, K, S>
				: DialectFact<Db, "operandRules">[Op] extends { probeOnly: true }
					? never // SQLT-85: the rows only type a bare parameter; the operator's `operatorRows` rule types the rest
					: PickRow<Rows, Lv, Rv> extends infer Picked
						? [Picked] extends [never]
							? [
									NoOwnType<Lv>,
									NoOwnType<Rv>,
									[TextPairRow<Rows>] extends [never] ? false : true,
								] extends [true, true, true]
								? Nullability<Lv, Rv, TextPairRow<Rows>> // #395: `'a' @@ 'b'` is `text @@ text`
								: S extends true
									? FormatError<Errors["PGVECTOR_OPERATOR_OPERANDS"], [Op, Lv["type"], Rv["type"]]>
									: never
							: Nullability<Lv, Rv, Picked>
						: never
		: never
	: never

type Row = readonly [string, string, string]

/**
 * #395: two operands of no type of their own (string literals, NULL, bare parameters) take the row whose sides are
 * both of the text class, as PostgreSQL does: an unknown operand prefers the string category, so `'a' @@ 'b'` and
 * `$1 @@ $2` are `text @@ text` (PostgreSQL 17: `pg_typeof('a' @@ 'b')` is boolean, `prepare p as select $1 @@ $2`
 * takes `{text,text}`). `never` when no row is (`'a' <-> 'b'` is "operator is not unique" there as well).
 */
type TextPairRow<Rows extends readonly Row[]> = Rows extends readonly [
	infer H extends Row,
	...infer T extends readonly Row[],
]
	? H extends readonly ["text", "text", string]
		? H
		: TextPairRow<T>
	: never

/** How an operand fits a side of a row: `exact`, `loose` (a string literal, NULL or an unknown type fit any type), or never. */
type Fit<P extends string, V extends SqlTypeShape> = P extends "prefix"
	? V["type"] extends "boolean"
		? "exact" // the TRUE the parser gives a prefix operator: the right operand alone decides (PGT-61: `!! 'a'`, `!! null`)
		: never
	: V extends { untyped: true }
		? "loose"
		: V["type"] extends "null" | "unknown"
			? "loose"
			: P extends "text"
				? [SqlComparisonClass<V["type"]>] extends ["text"]
					? "exact"
					: never
				: V["type"] extends P
					? "exact"
					: never

/** The first row both operands fit, one of them exactly. */
type PickRow<Rows extends readonly Row[], Lv extends SqlTypeShape, Rv extends SqlTypeShape> = Rows extends readonly [
	infer H extends Row,
	...infer T extends readonly Row[],
]
	? [Fit<H[0], Lv>, Fit<H[1], Rv>] extends infer F extends [string, string]
		? "exact" extends F[number]
			? [F[0]] extends [never]
				? PickRow<T, Lv, Rv>
				: [F[1]] extends [never]
					? PickRow<T, Lv, Rv>
					: H
			: PickRow<T, Lv, Rv>
		: PickRow<T, Lv, Rv>
	: never

/** CORE-2: the row's result, nullable when an operand is (the TRUE left side of a prefix operator is not an operand). */
type Nullability<Lv extends SqlTypeShape, Rv extends SqlTypeShape, R> = R extends readonly [
	infer P extends string,
	string,
	infer Result extends string,
]
	? (P extends "prefix" ? false : Lv["nullable"]) extends false
		? Rv["nullable"] extends false
			? SqlType<Result>
			: Nullable<SqlType<Result>>
		: Nullable<SqlType<Result>>
	: never

/** A parameter on the right takes the right side of the first row the left operand fits exactly. */
type ProbeRight<
	Rows extends readonly Row[],
	Lv extends SqlTypeShape,
	K extends string | number,
	S,
	All extends readonly Row[] = Rows,
> = Rows extends readonly [infer H extends Row, ...infer T extends readonly Row[]]
	? "exact" extends Fit<H[0], Lv>
		? ParamProbeFound<K, SqlType<H[1]>>
		: ProbeRight<T, Lv, K, S, All>
	: NoOwnType<Lv> extends true
		? ProbeTextPair<All, K, S> // #395: `'a' @@ $1`
		: S extends true
			? ParamUnresolved<K>
			: never

/** A parameter on the left takes the left side of the first row the right operand fits exactly. */
type ProbeLeft<
	Rows extends readonly Row[],
	Rv extends SqlTypeShape,
	K extends string | number,
	S,
	All extends readonly Row[] = Rows,
> = Rows extends readonly [infer H extends Row, ...infer T extends readonly Row[]]
	? "exact" extends Fit<H[1], Rv>
		? H[0] extends "prefix"
			? never
			: ParamProbeFound<K, SqlType<H[0]>>
		: ProbeLeft<T, Rv, K, S, All>
	: NoOwnType<Rv> extends true
		? ProbeTextPair<All, K, S> // #395: `$1 @@ 'b'`, `$1 @@ $2`
		: S extends true
			? ParamUnresolved<K>
			: never

/** #395: an operand with no type of its own: a string literal, NULL, an unknown type or a bare parameter. */
type NoOwnType<V extends SqlTypeShape> = V extends { type: "param-probe" }
	? true
	: Fit<"text", V> extends infer F
		? [F] extends [never]
			? false
			: [F] extends ["loose"]
				? true
				: false
		: never

/** #395: a parameter opposite an operand of no type takes `text` when the operator has a {@link TextPairRow}. */
type ProbeTextPair<Rows extends readonly Row[], K extends string | number, S> = [TextPairRow<Rows>] extends [never]
	? S extends true
		? ParamUnresolved<K>
		: never
	: ParamProbeFound<K, SqlType<"text">>
