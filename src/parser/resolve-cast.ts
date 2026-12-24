import type { DialectCastRow, NoBooleanCastTypes } from "../core/dialect-types.ts"
import type { JsqlDatabaseShape } from "../core/jsql-shapes.ts"
import type {
	NonNull,
	Nullable,
	SqlArray,
	SqlText,
	SqlType,
	SqlTypeOf,
	SqlTypeShape,
	SqlUnknown,
} from "../core/sql-type-shape.ts"
import type { DbtyperErrorShape, Errors, FormatError } from "../dbtyper-error.ts"
import type { CastExtensionError } from "../core/dialect-extensions.ts"
import type { ExpressionParamsShape, ScalarExprAst } from "./parse-expression-ast.ts"
import type { ScopeMap } from "./parser-scope.ts"
import type { ResolveExpressionAST } from "./resolve-expression.ts"
import type { EnumCastCheck, WithEnumCheck } from "./parse-enum-checks.ts"
import type { ResolveUserType } from "./parse-sql-type-words.ts"

/**
 * The written type name of a cast, its words joined by one space, as the lexer gives them (STMT-2: an unquoted word
 * folded, a quoted one as written, #258). PGT-12 (#163): each `[]` after the name
 * (a `"[]"` part) is kept as a `[]` suffix.
 */
export type SqlCastTypeNorm<P extends readonly string[]> = P extends readonly [
	infer H extends string,
	...infer T extends readonly string[],
]
	? T extends readonly []
		? H
		: H extends `${string}.`
			? `${H}${SqlCastTypeNorm<T>}` // `schema.type`: the dot joins without a space
			: T extends readonly ["[]", ...string[]]
				? `${H}${SqlCastTypeNorm<T>}`
				: `${H} ${SqlCastTypeNorm<T>}`
	: string

/** `expr::type` / `CAST(expr AS type)`: the operand's type, then the cast rule of the dialect and the enum label check. */
export type ResolveCastAst<
	Ast,
	Db extends JsqlDatabaseShape,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape,
> = Ast extends { expr: infer E extends ScalarExprAst; type_parts: infer P extends readonly string[] }
	? SqlCastTypeNorm<P> extends infer N extends string
		? CastExtensionError<Db, N> extends infer ExtErr extends DbtyperErrorShape
			? ExtErr // PGT-55: a cast to a pgvector type needs CREATE EXTENSION vector
			: CastOperandType<E, N, Db, Scope, Params> extends infer Ev
				? Ev extends DbtyperErrorShape
					? Ev
					: Ev extends SqlTypeShape
						? WithCastLabelCheck<Db, ResolveCastForDialect<Db, Ev, N>, E>
						: never
				: never
		: never
	: never

/**
 * The operand of a cast. #240: an empty `ARRAY[]` cast to an array type (`ARRAY[]::text[]`) takes its element type
 * from the cast, as PostgreSQL does; elsewhere it stays 3000 (FN-16).
 */
type CastOperandType<
	E extends ScalarExprAst,
	N extends string,
	Db extends JsqlDatabaseShape,
	Scope extends ScopeMap,
	Params extends ExpressionParamsShape,
> = E extends { kind: "array_ctor"; elements: readonly [] }
	? N extends `${string}[]`
		? SqlArray<SqlUnknown>
		: ResolveExpressionAST<E, Db, Scope, Params>
	: ResolveExpressionAST<E, Db, Scope, Params>

/** PGT-14: a string literal cast to an enum must be one of its labels; `Cast` otherwise. */
type WithCastLabelCheck<Db, Cast, Ast> = Cast extends SqlTypeShape
	? Cast["type"] extends "json" | "jsonb"
		? JsonLiteralCast<Cast, Ast>
		: WithEnumCheck<EnumCastCheck<Db, Cast, Ast>, Cast>
	: Cast

/** JSON-5: the literals `'[]'` and `'{}'` cast to json / jsonb are the empty array and object (`coalesce(json_agg(x), '[]'::jsonb)`). */
type JsonLiteralCast<Cast extends SqlTypeShape, Ast> = Ast extends { kind: "string"; value: "[]" }
	? SqlTypeOf<Cast["type"], { json: readonly [] }, Cast["nullable"]>
	: Ast extends { kind: "string"; value: "{}" }
		? SqlTypeOf<Cast["type"], { json: {} }, Cast["nullable"]>
		: Cast

/**
 * `CAST` / `::` result typing for SqlTypeShape: one rule over the type-name table of the chain's dialect (DLCT-5,
 * {@link DialectCastRow}); SQLT-6, SQLT-12: where the names only decide an affinity, the cast gives that affinity's type.
 */
type ResolveCastForDialect<Db, Ev extends SqlTypeShape, N extends string> = N extends `${infer Element}[]`
	? CastToArray<ResolveCastForDialect<Db, ArrayCastSource<Ev>, Element>, Ev>
	: N extends `${infer Sch}.${infer Tn}`
		? CastToNamedType<Db, Ev, Sch, Tn>
		: CastToNamedType<Db, Ev, DefaultSchemaOf<Db>, N>

/** PGT-12 (#163): a cast to `T[]` is an array of what a cast to `T` gives. */
type CastToArray<Element, Ev extends SqlTypeShape> = Element extends SqlTypeShape
	? Ev["type"] extends "null"
		? Nullable<SqlArray<NonNull<Element>>> // #290: `NULL::T[]` is a NULL array
		: SqlArray<Element>
	: Element

/** The value an element cast is checked against: the element of an array value, text (a literal `'{…}'`) otherwise. */
type ArrayCastSource<Ev extends SqlTypeShape> = Ev["type"] extends "null"
	? Ev
	: Ev extends { type: "array"; arg: infer Element extends SqlTypeShape }
		? Element
		: SqlText

/** The type a cast to the written name gives a parameter (CORE-6): the built-in cast row, an array of it for `T[]`. */
export type CastTargetShape<Db, Ev extends SqlTypeShape, N extends string> = N extends `${infer Element}[]`
	? CastToArray<CastTargetShape<Db, Ev, Element>, Ev>
	: ResolveCastFromShape<Db, Ev, N>

/** PGT-13, PGT-22: a cast to a type name: an enum or a domain of the chain, else the dialect's built-in type. */
type CastToNamedType<Db, Ev extends SqlTypeShape, Schema extends string, N extends string> =
	ResolveUserType<Db, Schema, SqlType<N>> extends [infer U extends SqlTypeShape, boolean, string]
		? U["type"] extends N
			? ResolveCastFromShape<Db, Ev, N>
			: Ev["type"] extends "null"
				? Nullable<U> // #290
				: U
		: ResolveCastFromShape<Db, Ev, N>

type DefaultSchemaOf<Db> = Db extends { defaultSchema: infer D extends string } ? D : ""

/** The built-in cast of a value to a written type name: the row of the dialect's table, its guard against the value. */
type ResolveCastFromShape<Db, Ev extends SqlTypeShape, N extends string> = Ev["type"] extends "null"
	? DialectCastRow<Db, N> extends [infer T extends string, string, string]
		? Nullable<SqlType<T>> // #290: `NULL::T` is a NULL of type T
		: never
	: DialectCastRow<Db, N> extends [infer T extends string, infer Guard extends string, infer Name extends string]
		? Guard extends "no-boolean"
			? Ev["type"] extends "boolean"
				? FormatError<Errors["CANNOT_CAST_BOOLEAN_TO_INTEGER"], [Name]>
				: SqlType<T>
			: Guard extends "no-number"
				? Ev["type"] extends NoBooleanCastTypes
					? FormatError<Errors["CANNOT_CAST_INTEGER_TO_BOOLEAN"], [Ev["type"]]>
					: SqlType<T>
				: Ev["arg"] extends { json: unknown }
					? CastKeepsJson<Ev, T>
					: SqlType<T>
		: never

/** JSON-2: `::json` / `::jsonb` of a value with a structural JSON type keeps it. */
type CastKeepsJson<Ev extends SqlTypeShape, T extends string> = T extends "json" | "jsonb"
	? SqlTypeOf<T, Ev["arg"], false>
	: SqlType<T>

/** True when a cast to the written type name gives text (a cast to a text type is a non-numeric head of `*`). */
export type CastGivesText<Db, N extends string> = DialectCastRow<Db, N>[0] extends "text" ? true : false
