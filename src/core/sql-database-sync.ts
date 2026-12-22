import type { JsqlDatabaseShape } from "./jsql-shapes.ts"
import type { EmptyExpressionParams } from "../parser/parse-expression-ast.ts"
import type { DriverConfig, ParamsDriverConfig, SqlDriver } from "./sql-driver.ts"
import { isStatementWithoutRows, STREAM_REQUIRES_ROWS_MESSAGE } from "./stream-requires-rows.ts"
import type { ParamPrimitive } from "./sql-database.ts"
import type {
	CheckSqlValid,
	CheckSqlValidForStream,
	ParsedSql,
	QueryParams,
	QueryReturnType,
	RequireLiteralSql,
	SqlSelectRowObject,
} from "./sql-query-types.ts"

/**
 * SQLT-83 (SQLT-Q23 A): the methods a database has when its driver config says `synchronous: true` (the built-in
 * SQLite drivers). They check, type and bind exactly as `query` / `stream` of {@link DataBase}; only the promise is
 * gone. A database without such a driver (PostgreSQL, a `createDriver` driver without sync methods) has none of them.
 */
export type SyncMethodsOf<Db extends JsqlDatabaseShape, Config extends DriverConfig> = [Config] extends [never]
	? {} // an untyped (`never`) config: no sync methods, and the database must not become `never` either
	: [Config] extends [{ synchronous: true }]
		? DataBaseSync<Db, Config>
		: {}

type DataBaseSync<Db extends JsqlDatabaseShape, Config extends DriverConfig> = {
	/** `query` without the promise (SQLT-83): the rows array for SELECT/RETURNING, `[]` for other statements. */
	querySync<Stmt extends string>(
		statement: Stmt extends NoInfer<
			CheckSqlValid<ParamsDriverConfig<Config, null>, Db, ParsedSql<Stmt>, EmptyExpressionParams>
		>
			? RequireLiteralSql<Stmt> // RUN-51
			: NoInfer<CheckSqlValid<ParamsDriverConfig<Config, null>, Db, ParsedSql<Stmt>, EmptyExpressionParams>>,
	): QueryReturnType<ParamsDriverConfig<Config, null>, Db, ParsedSql<Stmt>, EmptyExpressionParams>

	querySync<
		Stmt extends string,
		V extends ParamPrimitive,
		ParamsValues extends Record<string, V | object> | readonly (V | object)[] | readonly [],
	>(
		statement: Stmt extends NoInfer<
			CheckSqlValid<
				ParamsDriverConfig<Config, ParamsValues>,
				Db,
				ParsedSql<Stmt>,
				QueryParams<Config, Db, ParsedSql<Stmt>, ParamsValues>
			>
		>
			? RequireLiteralSql<Stmt> // RUN-51
			: NoInfer<
					CheckSqlValid<
						ParamsDriverConfig<Config, ParamsValues>,
						Db,
						ParsedSql<Stmt>,
						QueryParams<Config, Db, ParsedSql<Stmt>, ParamsValues>
					>
				>,
		params: ParamsValues,
	): QueryReturnType<
		ParamsDriverConfig<Config, ParamsValues>,
		Db,
		ParsedSql<Stmt>,
		QueryParams<Config, Db, ParsedSql<Stmt>, ParamsValues>
	>

	/** `stream` without the promise (SQLT-83): an `Iterable` of rows. Requires SELECT or RETURNING statements. */
	streamSync<Stmt extends string>(
		statement: Stmt extends NoInfer<
			CheckSqlValidForStream<ParamsDriverConfig<Config, null>, Db, ParsedSql<Stmt>, EmptyExpressionParams>
		>
			? RequireLiteralSql<Stmt> // RUN-51
			: NoInfer<
					CheckSqlValidForStream<ParamsDriverConfig<Config, null>, Db, ParsedSql<Stmt>, EmptyExpressionParams>
				>,
	): Iterable<SqlSelectRowObject<ParamsDriverConfig<Config, null>, Db, ParsedSql<Stmt>, EmptyExpressionParams>>

	streamSync<
		Stmt extends string,
		V extends ParamPrimitive,
		ParamsValues extends Record<string, V | object> | readonly (V | object)[] | readonly [],
	>(
		statement: Stmt extends NoInfer<
			CheckSqlValidForStream<
				ParamsDriverConfig<Config, ParamsValues>,
				Db,
				ParsedSql<Stmt>,
				QueryParams<Config, Db, ParsedSql<Stmt>, ParamsValues>
			>
		>
			? RequireLiteralSql<Stmt> // RUN-51
			: NoInfer<
					CheckSqlValidForStream<
						ParamsDriverConfig<Config, ParamsValues>,
						Db,
						ParsedSql<Stmt>,
						QueryParams<Config, Db, ParsedSql<Stmt>, ParamsValues>
					>
				>,
		params: ParamsValues,
	): Iterable<
		SqlSelectRowObject<
			ParamsDriverConfig<Config, ParamsValues>,
			Db,
			ParsedSql<Stmt>,
			QueryParams<Config, Db, ParsedSql<Stmt>, ParamsValues>
		>
	>
}

/**
 * SQLT-83 at run time: only a driver with `querySync` gives the database `querySync` / `streamSync`, as the type does
 * (`synchronous: true` in the driver config), so a PostgreSQL database has neither. Without `streamSync` on the driver
 * the rows of `querySync` are iterated, with the RUN-12 check of `stream`'s fallback.
 */
export function addSyncMethods(
	database: object,
	driver: SqlDriver<DriverConfig>,
	sent: (statement: string) => string = statement => statement,
): void {
	const querySync = driver.querySync?.bind(driver)
	if (querySync === undefined) {
		return
	}
	const streamSync = driver.streamSync?.bind(driver)
	Object.assign(database, {
		querySync: (statement: string, params?: Record<string, unknown>) => querySync(sent(statement), params),
		streamSync: (original: string, params?: Record<string, unknown>): Iterable<unknown> => {
			const statement = sent(original) // RUN-54, RUN-57 (`sent` of the database)
			if (streamSync !== undefined) {
				return streamSync(statement, params)
			}
			const rows = querySync(statement, params)
			if (rows.length === 0 && isStatementWithoutRows(statement)) {
				throw new Error(STREAM_REQUIRES_ROWS_MESSAGE)
			}
			return rows
		},
	})
}
