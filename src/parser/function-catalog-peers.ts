import type { AnyComparisonClass, ShapeComparisonClass } from "../core/comparison-classes.ts"
import type { ComparisonClassesOf, DialectFact } from "../core/dialect-lookup.ts"
import type { SqlTypeShape } from "../core/sql-type-shape.ts"
import type { Errors, FormatError } from "../dbtyper-error.ts"
import type { IsPeerTypedRow } from "./function-catalog.ts"
import type { SameComparisonClass } from "./resolve-expression-compare.ts"

/**
 * CORE-21, EXPR-26 (#413): the arguments of a peer-typed row (`greatest`, `least`, `coalesce`, `nullif`, the
 * `params` column "peer") are resolved to one type, so in a dialect whose `peerClasses` fact is "one" (PostgreSQL:
 * "GREATEST types integer and text cannot be matched") they must all be in one comparison class: `dbtyper:2500`
 * otherwise. SQLite ("any") hands back whichever argument was chosen (the union, #414). `true` when the check passes.
 *
 * Each argument is compared with one anchor: the first one of a definite class that is not an untyped string literal
 * (a NULL literal, a parameter of unknown type and `'…'` fit many classes; `greatest(a, '5')` is valid PostgreSQL).
 * Comparing with the anchor is enough, as a class other than the any-classes equals only itself.
 */
export type PeerClassCheck<Db, Row, ArgsRes extends readonly SqlTypeShape[], Args extends readonly unknown[]> =
	IsPeerTypedRow<Row> extends true
		? DialectFact<Db, "functionCatalog">["peerClasses"] extends "one"
			? PeerAnchor<ArgsRes, Args, ComparisonClassesOf<Db>> extends infer A extends SqlTypeShape
				? AllInClassOf<A, ArgsRes, Args, ComparisonClassesOf<Db>>
				: true
			: true
		: true

/** The first argument of a definite class that is not an untyped string literal; `never` for none. */
type PeerAnchor<
	ArgsRes extends readonly SqlTypeShape[],
	Args extends readonly unknown[],
	Classes,
> = ArgsRes extends readonly [infer H extends SqlTypeShape, ...infer T extends readonly SqlTypeShape[]]
	? Args extends readonly [infer HAst, ...infer TAst]
		? HAst extends { kind: "string" }
			? PeerAnchor<T, TAst, Classes>
			: ShapeComparisonClass<H, Classes> extends AnyComparisonClass
				? PeerAnchor<T, TAst, Classes>
				: H
		: never
	: never

type AllInClassOf<
	A extends SqlTypeShape,
	ArgsRes extends readonly SqlTypeShape[],
	Args extends readonly unknown[],
	Classes,
> = ArgsRes extends readonly [infer H extends SqlTypeShape, ...infer T extends readonly SqlTypeShape[]]
	? Args extends readonly [infer HAst, ...infer TAst]
		? SameComparisonClass<A, H, never, HAst, Classes> extends true
			? AllInClassOf<A, T, TAst, Classes>
			: FormatError<Errors["INCOMPATIBLE_TYPES_IN_COMPARISON"], []>
		: true
	: true
