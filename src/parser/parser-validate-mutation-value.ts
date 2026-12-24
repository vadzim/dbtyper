import type { ParamProbeFound, ProbeKeyOf } from "../core/param-probe.ts"
import type { ValueMismatchError } from "../core/dialect-types.ts"
import type { ComparisonClassesOf, DialectFact } from "../core/dialect.ts"
import type { JsqlColumnFactsEntry, JsqlDataShape } from "../core/jsql-shapes.ts"
import type { FormatError, Errors } from "../dbtyper-error.ts"
import type { EnumAssignmentCheck, WithEnumCheck } from "./parse-enum-checks.ts"
import type { SameComparisonClass } from "./resolve-expression.ts"
import type { IsSqlTextType } from "./resolve-operators.ts"
import type { JsqlDataGetColumnType } from "../core/jsql-utils.ts"
import type { SqlTypeShape } from "../core/sql-type-shape.ts"
import type { JsonAssignmentCheck } from "../core/json-types.ts"
import type { ShapeComparisonClass } from "../core/comparison-classes.ts"
import type { ExpressionErrorAt } from "./expression-place.ts"

/** The facts recorded for a column (`column_facts`): its entry, or `{}` when it has none. */
export type ColumnFacts<Tbl extends JsqlDataShape, Col extends string> = Tbl extends {
	column_facts: infer F extends { [K: string]: JsqlColumnFactsEntry }
}
	? Col extends keyof F
		? F[Col]
		: {}
	: {}

type InsertColNotNull<Tbl extends JsqlDataShape, Col extends string> =
	ColumnFacts<Tbl, Col> extends { nullability: "not_null" } ? true : false

export type ValidateMutationValueForColumn<
	Tbl extends JsqlDataShape,
	Col extends string,
	Val extends SqlTypeShape,
	Db = never,
	ValAst = never,
> =
	JsqlDataGetColumnType<Tbl, Col> extends infer ColSql extends SqlTypeShape
		? WithEnumCheck<
				EnumAssignmentCheck<Db, ColSql, ValAst>,
				ValidateMutationValueBySql<Tbl, Col, Val, ColSql, Db, ValAst>
			>
		: FormatError<Errors["UNKNOWN_COLUMN"], [Col, "INSERT"]>

type ValidateMutationValueBySql<
	Tbl extends JsqlDataShape,
	Col extends string,
	Val extends SqlTypeShape,
	ColSql extends SqlTypeShape,
	Db,
	ValAst,
> = Val["type"] extends "param-probe"
	? // CORE-6: the column gives an untyped parameter its type (`null` too for a nullable column)
		ParamProbeFound<ProbeKeyOf<Val>, ColSql>
	: Val["type"] extends "null"
		? InsertColNotNull<Tbl, Col> extends true
			? ValueErrorAt<FormatError<Errors["NULL_NOT_ALLOWED_NOT_NULL_COLUMN"], [Col]>, ValAst>
			: true
		: AssignmentFits<Db, Val, ColSql, ValAst> extends true
			? ColSql extends { arg: { declared: true } } // JSON-11: a declared JSON type
				? JsonAssignmentCheck<ColSql, Val, Col, false>
				: true
			: ValueErrorAt<ValueMismatchError<Db, Col, ColSql["type"]>, ValAst>

/**
 * ERR-14, ERR-Q10 A (#393): the error of a value that does not fit its column, at the value's first token (known in
 * the text read again for the place of the error, src/core/error-statement.ts); without the value's tree it keeps
 * none. Error path only.
 */
export type ValueErrorAt<E, ValAst> = [ValAst] extends [never] ? E : ExpressionErrorAt<E, ValAst>

/**
 * A value assigned to a column of type `ColSql` (INSERT VALUES, INSERT … SELECT, UPDATE SET, DEFAULT): the `=` class
 * rules (DML-16, EXPR-26), and into a text column a value of a class the dialect lists in `textAssignable` (#243).
 */
export type AssignmentFits<Db, Val extends SqlTypeShape, ColSql extends SqlTypeShape, ValAst = never> =
	SameComparisonClass<Val, ColSql, ValAst, never, ComparisonClassesOf<Db>> extends true
		? true
		: IsSqlTextType<ColSql> extends true
			? ShapeComparisonClass<Val> extends DialectFact<Db, "textAssignable">
				? true
				: false
			: false

/** A generated column (CORE-18) can be read, but never written. */
export type IsGeneratedColumn<Tbl extends JsqlDataShape, Col extends string> =
	ColumnFacts<Tbl, Col> extends { generated: true | { mode: "stored" | "virtual" } } ? true : false

/** PGT-25: a `GENERATED ALWAYS AS IDENTITY` column: not insertable unless `OVERRIDING {SYSTEM|USER} VALUE`. */
export type IsIdentityAlwaysColumn<Tbl extends JsqlDataShape, Col extends string> =
	ColumnFacts<Tbl, Col> extends { identity: true } ? true : false
