import type { ExtensionTypeName } from "./dialect-extensions.ts"
import type { JsqlDatabaseShape } from "./jsql-shapes.ts"
import type { DbtyperError, DbtyperErrorShape, Errors, FormatError, WithoutPlace } from "../dbtyper-error.ts"
import type { SqlTypeShape } from "./sql-type-shape.ts"
import type { SqlTypeShapeToTs } from "./sql-to-ts-conversion.ts"
import type { ExpressionParamsShape } from "../parser/parse-expression-ast.ts"
import type { ApplyStatements } from "../parser/parse-sql-statement.ts"
import type { ForUntypedCall, UntypedCallOf } from "../parser/statement-limits.ts"
import type { SqlSelectResultTs, IsNoRowsResult } from "./sql-select-result-helper.ts"
import type {
	DerivedInOnePass,
	DeriveParamColumn,
	DeriveQueryParams,
	ErrorParams,
	ParamDisplay,
} from "./param-probe.ts"
import type { Dialects, ParserSyntax, ParserSyntaxOf } from "./dialect.ts"
import type { DriverConfig, ParamsDriverConfig } from "./sql-driver.ts"
import type { SqlMigrations } from "./sql-migrations.ts"
import type { CacheResolve } from "./schema-cache.ts"
import type { ParserErrorReadAgain, PlacedErrorText } from "./error-statement.ts"
import type { DataBase } from "./sql-database.ts"

export type SqlSelectRowObject<
	Config extends DriverConfig,
	Db extends JsqlDatabaseShape,
	Stmt extends string,
	Params extends ExpressionParamsShape | DbtyperErrorShape,
> = Params extends ExpressionParamsShape
	? SqlSelectResultTs<Config, Db, Stmt, Params> extends infer R
		? R extends DbtyperErrorShape
			? never
			: { [K in keyof R]: R[K] }
		: never
	: never

/**
 * CORE-6 (CORE-Q12, #333): where `null` is accepted, `undefined` is too, for a driver that binds `undefined` as NULL
 * (`bindsUndefinedAsNull`: better-sqlite3, node:sqlite; postgres.js throws UNDEFINED_VALUE, so it stays 2509).
 */
type AcceptUndefinedAsNull<Config extends DriverConfig, Accepted> = Config extends { bindsUndefinedAsNull: true }
	? null extends Accepted
		? Accepted | undefined
		: Accepted
	: Accepted

/** CORE-6: the first value that is not of the TypeScript type the SQL gives its parameter, as an error. */
type CheckParamValues<
	Config extends DriverConfig,
	Db extends JsqlDatabaseShape,
	Stmt extends string,
	Params extends ExpressionParamsShape,
	Values,
	Parse = Params,
> = {
	[K in ParamKeys<Params>]: K extends keyof Values
		? Params[K] extends infer S extends SqlTypeShape
			? S["type"] extends "param-unused"
				? never // PARAM-14
				: [Values[K]] extends [
							AcceptUndefinedAsNull<
								Config,
								SqlTypeShapeToTs<
									S,
									Config extends { paramTypes: infer P extends Record<string, unknown> }
										? P
										: Config["scalarTypes"],
									Db
								>
							>,
					  ]
					? never
					: ValueTypeError<Config, Db, Stmt, Values, K, S>
			: never
		: never
}[ParamKeys<Params>] extends infer E
	? [E] extends [never]
		? Parse
		: E
	: never

/**
 * The keys that hold a parameter: the names of a record, the indexes of a tuple. A tuple's other keys (`length`, the
 * array methods) hold no SQL type, so checking them only cost instantiations on every positional query (#231).
 */
type ParamKeys<Params> = Params extends readonly unknown[] ? keyof Params & `${number}` : keyof Params & string

/** 2509: the hint for a `null` that was passed (the other wrong values need none). */
type NullHint<Values, K extends string> = null extends (K extends keyof Values ? Values[K] : never)
	? " (null is not accepted here; pass a value of the SQL type, or write IS NULL in the SQL)"
	: ""

/**
 * The error for a value of another type than its parameter's: PARAM-23 (2512) when an array is passed for one value,
 * with the dialect's list idiom over the column the parameter was compared with ({@link DeriveParamColumn}, run only
 * here, on the error path); else 2509.
 */
type ValueTypeError<
	Config extends DriverConfig,
	Db extends JsqlDatabaseShape,
	Stmt extends string,
	Values,
	K extends string,
	S extends SqlTypeShape,
> =
	ParamDisplay<K, Dialects[Config["dialect"]]["positionalParamSign"]> extends infer P extends string
		? [K extends keyof Values ? Values[K] : never] extends [readonly unknown[]]
			? S["type"] extends
					"array" | ExtensionTypeName // PGT-58: `number[]` for a pgvector parameter is 2509
				? FormatError<Errors["INCOMPATIBLE_PARAMETER_VALUE_TYPE"], [P, NullHint<Values, K>]>
				: Dialects[Config["dialect"]]["listParamHint"] extends readonly [
							infer B extends string,
							infer M extends string,
							infer A extends string,
					  ]
					? FormatError<
							Errors["PARAMETER_TAKES_ONE_VALUE_NOT_ARRAY"],
							[
								P,
								`${B}${DeriveParamColumn<Db, Stmt, ParserSyntaxOf<ParamsDriverConfig<Config, Values>>, Values, K>}${M}${P}${A}`,
							]
						>
					: never
			: FormatError<Errors["INCOMPATIBLE_PARAMETER_VALUE_TYPE"], [P, NullHint<Values, K>]>
		: never

/**
 * The parameter types of a query, derived from the SQL (CORE-6, CORE-7), or the error for a parameter without a
 * derivable type or a value of another type than the SQL's.
 */
export type QueryParams<Config extends DriverConfig, Db extends JsqlDatabaseShape, Stmt extends string, Values> =
	DeriveQueryParams<Db, Stmt, ParserSyntaxOf<ParamsDriverConfig<Config, Values>>, Values> extends infer P
		? P extends DbtyperErrorShape
			? P
			: P extends DerivedInOnePass<infer Parse, infer Types>
				? CheckParamValues<Config, Db, Stmt, Types, Values, Parse>
				: P extends ExpressionParamsShape
					? CheckParamValues<Config, Db, Stmt, P, Values>
					: never
		: never

/**
 * The SQL types of a query's parameters (CORE-6), or the error of {@link QueryParams}. `QueryParams` itself is what the
 * parser is run with, and after a run that typed parameters where they stand (#234) those are still probes in it.
 */
export type QueryParamSqlTypes<Config extends DriverConfig, Db extends JsqlDatabaseShape, Stmt extends string, Values> =
	DeriveQueryParams<Db, Stmt, ParserSyntaxOf<ParamsDriverConfig<Config, Values>>, Values> extends infer P
		? P extends DbtyperErrorShape
			? P
			: P extends DerivedInOnePass<ExpressionParamsShape, infer Types>
				? CheckParamValues<Config, Db, Stmt, Types, Values>
				: P extends ExpressionParamsShape
					? CheckParamValues<Config, Db, Stmt, P, Values>
					: never
		: never

type FormatErrorText<Code extends number, Msg extends string> = `error [dbtyper:${Code}]: ${Msg}`

/**
 * RUN-51 (#327): `true` for a member of `S` that is not a finite literal: `string`, or a template with a `${string}`,
 * `${number}` or `${bigint}` hole. Such a key makes `Record` an index signature, which `{}` satisfies; a literal key makes a
 * required property, which `{}` lacks. One mapped type per member, no walk over the text.
 */
type HasSqlHole<S extends string> = S extends unknown ? ({} extends Record<S, 0> ? true : false) : never

/**
 * RUN-51 (#327): the SQL the parser sees. SQL with a hole is never parsed (it would read the hole as an empty name or a
 * word `${number}`, and a migration with a hole would add tables a query with another hole then matches, P-11): it is
 * read as plain `string`, which every check passes untouched, and {@link RequireLiteralSql} turns it into `2120`.
 */
export type ParsedSql<Stmt extends string> = true extends HasSqlHole<Stmt> ? string : Stmt

/** RUN-51: SQL typed as `string` or as a template with a `string`/`number` hole is never accepted; a literal passes through. */
export type RequireLiteralSql<Stmt extends string> =
	// PKG-1: on TypeScript 6 every query and migration is refused with the message, not left to fail in the parser
	// as TS2589.
	OldTypeScript extends true
		? "dbtyper needs TypeScript 7.0 or newer"
		: true extends HasSqlHole<Stmt>
			? FormatError<Errors["SQL_NOT_STRING_LITERAL"], []> extends DbtyperError<infer Code, infer Msg>
				? FormatErrorText<Code, Msg>
				: never
			: Stmt

/**
 * PKG-1: TypeScript 6 splits a string type by UTF-16 unit (the emoji leaves a rest), TypeScript 7 by code point.
 * typescript-eslint runs on TypeScript 6 (TypeScript 7 has no JavaScript API) and must read the queries of our own
 * tests: scripts/typescript-6-tool.ts, part of its programs only, adds `typescript6Tool` to {@link TypeScript6Tool}.
 */
type OldTypeScript = "typescript6Tool" extends keyof TypeScript6Tool
	? false
	: "\u{1F600}" extends `${infer _}${infer R}`
		? R extends ""
			? false
			: true
		: false

/** Empty here; see {@link OldTypeScript}. */
export interface TypeScript6Tool {
	readonly none?: never
}

/**
 * The error of `.stream()` (requires SELECT or RETURNING) as code and message, or `null` when it is valid, for
 * `GetStreamError`. {@link CheckSqlValidForStream} is the same test written as text; the two change together.
 */
type StreamSqlError<
	Config extends DriverConfig,
	Db extends JsqlDatabaseShape,
	Stmt extends string,
	Params extends ExpressionParamsShape | DbtyperErrorShape | null,
> = Params extends DbtyperErrorShape
	? WithoutPlace<Params>
	: Params extends ExpressionParamsShape | null
		? SqlSelectResultTs<Config, Db, Stmt, Params> extends infer E extends DbtyperErrorShape
			? WithoutPlace<ForUntypedCall<E, "streamUntyped">>
			: null
		: never

/**
 * The error of a query or a migration as code and message, or `null` when it is valid, for `GetQueryError` /
 * `GetApplyError` (ERR-13: without the place). {@link CheckSqlValid} is the same test written as text; the two change
 * together.
 */
type SqlError<
	Config extends DriverConfig,
	Db extends JsqlDatabaseShape,
	Stmt extends string,
	Params extends ExpressionParamsShape | DbtyperErrorShape | null,
> = Params extends DbtyperErrorShape
	? WithoutPlace<Params>
	: Params extends ExpressionParamsShape | null
		? ApplyStatements<Db, Stmt, Params, ParserSyntaxOf<Config>>[1] extends infer E extends DbtyperErrorShape
			? WithoutPlace<ForUntypedCall<ParserErrorReadAgain<E, Config, Db, Stmt, Params>, UntypedCallOf<Config>>>
			: // CORE-14: a result column with no TypeScript mapping is an error, never `unknown`
				SqlSelectResultTs<Config, Db, Stmt, Params> extends infer E extends DbtyperErrorShape
				? IsNoRowsResult<E> extends true
					? null
					: WithoutPlace<E>
				: null
		: never

/**
 * Type check for .stream() - requires SELECT or RETURNING. Written out, not built on {@link StreamSqlError}: this runs
 * on every call, where one more alias costs every valid query (ERR-21).
 */
export type CheckSqlValidForStream<
	Config extends DriverConfig,
	Db extends JsqlDatabaseShape,
	Stmt extends string,
	Params extends ExpressionParamsShape | DbtyperErrorShape | null,
> =
	// RUN-51: plain `string` (also SQL with a hole, via ParsedSql) is not parsed: `2120` comes from RequireLiteralSql, not 3501
	string extends Stmt
		? Stmt
		: Params extends DbtyperError<infer PCode, infer PMsg>
			? ParamsErrorText<Params, Config, Db, Stmt, PCode, PMsg>
			: Params extends ExpressionParamsShape | null
				? SqlSelectResultTs<Config, Db, Stmt, Params> extends infer E extends DbtyperErrorShape
					? PlacedErrorText<ForUntypedCall<E, "streamUntyped">, Config, Db, Stmt, Params, true>
					: Stmt
				: never

/**
 * The text of an error found while the parameters were typed: an error of the parser run with them (#389,
 * `ErrorParams`) has its place in the SQL like any other; a parameter value of the wrong type has none (ERR-19).
 */
type ParamsErrorText<
	E extends DbtyperErrorShape,
	Config extends DriverConfig,
	Db extends JsqlDatabaseShape,
	Stmt extends string,
	Code extends number,
	Msg extends string,
> =
	E extends ErrorParams<infer P extends ExpressionParamsShape>
		? PlacedErrorText<E, Config, Db, Stmt, P, false>
		: FormatErrorText<Code, Msg>

/** The check of a query or a migration: written out, not built on {@link SqlError}, as {@link CheckSqlValidForStream}. */
export type CheckSqlValid<
	Config extends DriverConfig,
	Db extends JsqlDatabaseShape,
	Stmt extends string,
	Params extends ExpressionParamsShape | DbtyperErrorShape | null,
> =
	Params extends DbtyperError<infer PCode, infer PMsg>
		? ParamsErrorText<Params, Config, Db, Stmt, PCode, PMsg>
		: Params extends ExpressionParamsShape | null
			? ApplyStatements<Db, Stmt, Params, ParserSyntaxOf<Config>>[1] extends infer E extends DbtyperErrorShape
				? PlacedErrorText<ForUntypedCall<E, UntypedCallOf<Config>>, Config, Db, Stmt, Params, false>
				: // CORE-14: a result column with no TypeScript mapping is an error, never `unknown`
					SqlSelectResultTs<Config, Db, Stmt, Params> extends infer E extends DbtyperErrorShape
					? IsNoRowsResult<E> extends true
						? Stmt
						: PlacedErrorText<E, Config, Db, Stmt, Params, true>
					: Stmt
			: never

/** SCHEMA-6, STMT-Q5: the last statement is DDL or a skipped statement (the parser marks its result `ddl`). */
type IsDdlStatement<
	Db extends JsqlDatabaseShape,
	Text extends string,
	Params extends ExpressionParamsShape | null,
	Syntax extends ParserSyntax,
> = ApplyStatements<Db, Text, Params, Syntax> extends [unknown, unknown, { ddl: true }, ...unknown[]] ? true : false

/** Return type for .query() - typed array for SELECT/RETURNING, an empty row list for statements without rows (CORE-13) */
export type QueryReturnType<
	Config extends DriverConfig,
	Db extends JsqlDatabaseShape,
	Stmt extends string,
	Params extends ExpressionParamsShape | DbtyperErrorShape,
> = Params extends ExpressionParamsShape
	? SqlSelectResultTs<Config, Db, Stmt, Params> extends DbtyperErrorShape
		? IsNoRowsResult<SqlSelectResultTs<Config, Db, Stmt, Params>> extends true
			? // SCHEMA-6, STMT-Q5: DDL or a skipped statement last: `unknown`; DML without RETURNING: `[]` (CORE-13)
				IsDdlStatement<Db, Stmt, Params, ParserSyntaxOf<Config>> extends true
				? unknown
				: []
			: unknown
		: Array<SqlSelectRowObject<Config, Db, Stmt, Params>>
	: unknown

/** RUN-51: the `2120` of {@link RequireLiteralSql} as an error object for the `Get*Error` helpers, or `null`. */
type LiteralSqlError<Stmt extends string> =
	true extends HasSqlHole<Stmt> ? FormatError<Errors["SQL_NOT_STRING_LITERAL"], []> : null

/** RUN-61: `D` must be a `sqlMigrations(…)` value; anything else is a compile error here, not a `never` result. */
/**
 * RUN-61: the bounds of the `Get*Error` types, by members only a database / a migrations value has. A bound of
 * `DataBaseAsync<any, any>` does not work: `Db` is invariant there, and `any` is banned by lint.
 */
export type DatabaseBound = { __db: unknown; __config: unknown }
export type MigrationsBound = { database: unknown; applyUntyped: unknown }

export type GetApplyError<D extends MigrationsBound, Stmt extends string> =
	D extends SqlMigrations<infer Db, infer Config, infer C>
		? Stmt extends unknown
			? true extends HasSqlHole<Stmt>
				? LiteralSqlError<Stmt>
				: SqlError<ParamsDriverConfig<Config, null, false>, CacheResolve<Db, Config, C>, ParsedSql<Stmt>, null>
			: never
		: never

export type GetQueryError<
	D extends DatabaseBound,
	Stmt extends string,
	ParamsValues extends Record<string, unknown> | readonly unknown[] | null = null,
> =
	D extends DataBase<infer Db, infer Config>
		? Stmt extends unknown
			? true extends HasSqlHole<Stmt>
				? LiteralSqlError<Stmt>
				: SqlError<
						ParamsDriverConfig<Config, ParamsValues>,
						Db,
						ParsedSql<Stmt>,
						QueryParams<Config, Db, ParsedSql<Stmt>, ParamsValues>
					>
			: never
		: never

export type GetStreamError<
	D extends DatabaseBound,
	Stmt extends string,
	ParamsValues extends Record<string, unknown> | readonly unknown[] | null = null,
> =
	D extends DataBase<infer Db, infer Config>
		? Stmt extends unknown
			? true extends HasSqlHole<Stmt>
				? LiteralSqlError<Stmt>
				: StreamSqlError<
						ParamsDriverConfig<Config, ParamsValues>,
						Db,
						ParsedSql<Stmt>,
						QueryParams<Config, Db, ParsedSql<Stmt>, ParamsValues>
					>
			: never
		: never

/** RUN-61: the default `{}` of the public check types means no parameters, the `null` of `query(sql)`. */
type PublicParamValues<Params> = [keyof Params] extends [never] ? null : Params

type PublicParams<Config extends DriverConfig, Db extends JsqlDatabaseShape, Sql extends string, Values> = QueryParams<
	Config,
	Db,
	ParsedSql<Sql>,
	Values
>

/**
 * RUN-61 (RUN-Q20): `Sql` when it is valid for database type `D` with these params, else the dbtyper error text, the
 * same as `query` takes (RUN-9, RUN-51). For a parameter `sql: CheckedSql<D, S, P>` of a function over another API.
 * `NoInfer` keeps `S` inferred from the argument alone (#279).
 */
export type CheckedSql<D, Sql extends string, Params = {}> =
	D extends DataBase<infer Db, infer Config>
		? PublicParamValues<Params> extends infer Values
			? Sql extends NoInfer<
					CheckSqlValid<
						ParamsDriverConfig<Config, Values>,
						Db,
						ParsedSql<Sql>,
						PublicParams<Config, Db, Sql, Values>
					>
				>
				? RequireLiteralSql<Sql>
				: NoInfer<
						CheckSqlValid<
							ParamsDriverConfig<Config, Values>,
							Db,
							ParsedSql<Sql>,
							PublicParams<Config, Db, Sql, Values>
						>
					>
			: never
		: never

/**
 * RUN-61, RUN-5: one result row of `Sql` for database type `D` (what `.get()` returns); `never` for a statement
 * without rows and for invalid SQL (see {@link GetQueryError}).
 */
export type QueryRow<D, Sql extends string, Params = {}> =
	D extends DataBase<infer Db, infer Config>
		? PublicParamValues<Params> extends infer Values
			? QueryReturnType<
					ParamsDriverConfig<Config, Values>,
					Db,
					ParsedSql<Sql>,
					PublicParams<Config, Db, Sql, Values>
				> extends Array<infer Row>
				? Row
				: never
			: never
		: never
