/**
 * The TypeScript types dbtyper gives the parameters of a query (CORE-6), for tests that check them directly
 * (`→ params { … }` in the spec's Check lines): the same derivation and type map as `db.query`, or the error.
 */
import type { ParserSyntax, ParserSyntaxOf } from "../../src/core/dialect.ts"
import type { JsqlDatabaseShape } from "../../src/core/jsql-shapes.ts"
import type { DerivedInOnePass, DeriveQueryParams, ErrorParams } from "../../src/core/param-probe.ts"
import type { DataBase } from "../../src/core/sql-database.ts"
import type { ParamsDriverConfig } from "../../src/core/sql-driver.ts"
import type { ExpressionParamsShape } from "../../src/parser/parse-expression-ast.ts"
import type { ApplyStatements } from "../../src/parser/parse-sql-statement.ts"
import type { QueryParamSqlTypes } from "../../src/core/sql-query-types.ts"
import type { SqlTypeShape } from "../../src/core/sql-type-shape.ts"
import type { SqlTypeShapeToTs } from "../../src/core/sql-to-ts-conversion.ts"
import type { DbtyperErrorShape } from "../../src/dbtyper-error.ts"

export type QueryParamTypes<D, Stmt extends string, Values extends Record<string, unknown> | readonly unknown[]> =
	D extends DataBase<infer Db, infer Config>
		? QueryParamSqlTypes<Config, Db, Stmt, Values> extends infer P
			? P extends DbtyperErrorShape
				? P
				: {
						-readonly [K in keyof P]: P[K] extends infer S extends SqlTypeShape
							? SqlTypeShapeToTs<
									S,
									Config extends { paramTypes: infer M extends Record<string, unknown> }
										? M
										: Config["scalarTypes"],
									Db
								>
							: never
					}
			: never
		: never

/** What one derivation of the parameter types gives: the error, or the types with the parse they were found by. */
type DerivationOutcome<
	Db extends JsqlDatabaseShape,
	Stmt extends string,
	Syntax extends ParserSyntax,
	P,
> = P extends DbtyperErrorShape
	? WithoutErrorParams<P>
	: P extends DerivedInOnePass<infer Parse, infer Types>
		? ParseOutcome<Types, ApplyStatements<Db, Stmt, Parse, Syntax>>
		: P extends ExpressionParamsShape
			? ParseOutcome<P, ApplyStatements<Db, Stmt, P, Syntax>>
			: never

/** #389: an error without the parameters it was found with (they differ between the two derivations by design). */
type WithoutErrorParams<E> = { [K in keyof E as K extends keyof ErrorParams<never> ? never : K]: E[K] }

type ParseOutcome<Types, Parsed> = Parsed extends [unknown, infer Error, infer Result, ...unknown[]]
	? { types: Types; error: Error; result: Result }
	: never

type Same<A, B> = (<U>() => U extends A ? 1 : 2) extends <U>() => U extends B ? 1 : 2 ? true : false

/**
 * #234: the one-pass derivation of a query's parameter types against the retry loop it replaces (the same loop, run
 * with probes that never go on). When both give the same parameter types, error and result: `"in place"` (the last run
 * typed parameters where they stand and its parse is the result), `"retry loop"` (every parameter was typed by a
 * round of its own, as before) or `"error"` (the derivation ends in an error); both outcomes when they differ.
 */
export type OnePassAgainstRetryLoop<
	D,
	Stmt extends string,
	Values extends Record<string, unknown> | readonly unknown[],
> =
	D extends DataBase<infer Db, infer Config>
		? ParserSyntaxOf<ParamsDriverConfig<Config, Values>> extends infer Syntax extends ParserSyntax
			? DeriveQueryParams<Db, Stmt, Syntax, Values> extends infer P
				? DerivationOutcome<Db, Stmt, Syntax, P> extends infer OnePass
					? DerivationOutcome<
							Db,
							Stmt,
							Syntax,
							DeriveQueryParams<Db, Stmt, Syntax, Values, false>
						> extends infer RetryLoop
						? Same<OnePass, RetryLoop> extends true
							? P extends DbtyperErrorShape
								? "error"
								: P extends DerivedInOnePass<ExpressionParamsShape, ExpressionParamsShape>
									? "in place"
									: "retry loop"
							: { onePass: OnePass; retryLoop: RetryLoop }
						: never
					: never
				: never
			: never
		: never
