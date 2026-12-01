/**
 * The TypeScript types dbtyper gives the parameters of a query (CORE-6), for tests that check them directly
 * (`→ params { … }` in the spec's Check lines): the same derivation and type map as `db.query`, or the error.
 */
import type { DataBase } from "../../src/core/sql-database.ts"
import type { QueryParams } from "../../src/core/sql-query-types.ts"
import type { SqlTypeShape } from "../../src/core/sql-type-shape.ts"
import type { SqlTypeShapeToTs } from "../../src/core/sql-to-ts-conversion.ts"
import type { DbtyperErrorShape } from "../../src/dbtyper-error.ts"

export type QueryParamTypes<D, Stmt extends string, Values extends Record<string, unknown> | readonly unknown[]> =
	D extends DataBase<infer Db, infer Config>
		? QueryParams<Config, Db, Stmt, Values> extends infer P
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
