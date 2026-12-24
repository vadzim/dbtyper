import type { JsqlDatabaseShape } from "./jsql-shapes.ts"
import type { EmptyExpressionParams } from "../parser/parse-expression-ast.ts"
import type { Dialects } from "./dialect.ts"
import type { JsqlCreateSchema } from "./jsql-utils.ts"
import type { DbtyperErrorShape, Errors, FormatError } from "../dbtyper-error.ts"
import type { FunctionMapError } from "./sql-functions.ts"
import type { MigrationExport } from "./sql-migrations.ts"
import type { DriverConfig, DriverConfigDraft, ParamsDriverConfig, SqlDriver } from "./sql-driver.ts"
import type {
	CheckSqlValid,
	ParsedSql,
	RequireLiteralSql,
	CheckSqlValidForStream,
	QueryParams,
	QueryReturnType,
	SqlSelectRowObject,
} from "./sql-query-types.ts"
import type { SyncMethodsOf } from "./sql-database-sync.ts"
import type { TransactionOptionsOf } from "./transaction-options.ts"

/**
 * A parameter value that is a primitive. `query` and `stream` take it as a type parameter of its own (`V`) so that
 * TypeScript keeps a literal value as written (`{ sort: "name" }`, not `{ sort: string }`): PARAM-24 types a CASE sort
 * key as a union of literals. Objects and arrays (JSON, `Date`, PostgreSQL arrays) are inferred as before.
 */
export type ParamPrimitive = string | number | bigint | boolean | null | undefined

/** Configuration for {@link sqlMigrations}: logical schema name (default `public`) plus the runtime {@link SqlDriver}. */
export type SqlDatabaseConfig<Driver extends SqlDriver<DriverConfigDraft> = SqlDriver<DriverConfig>> = {
	defaultSchema?: string
	driver: Driver
}

/** The schemas a new chain starts with: those the dialect has built in (`initialSchemas`, SCHEMA-27, SQLT-25). */
export type InitialDatabase<
	Config extends DriverConfig,
	DS extends string,
> = Dialects[Config["dialect"]]["initialSchemas"] extends "main"
	? {
			// SQLT-25: SQLite has no schemas, only `main` (the default) and `temp`
			defaultSchema: DS
			// #102: the mapped form below must depend on `DS` (`DS & never` is `never`, adds no key). Compile cost:
			// with a plain literal `{ main: ...; temp: ... }` every `.apply()` of a SQLite chain costs ~6x more
			// instantiations (per-step instantiations are not cached) and 18 chained CREATE TABLEs hit TS2589.
			// A plain literal is FORBIDDEN here; test/sqlite/sqlt-102-long-chain.test-d.ts guards it.
			schemas: { [K in "main" | "temp" | (DS & never)]: JsqlCreateSchema }
			dialect: Config["dialect"]
			// SQLT-79: integer-millisecond dates (the driver's `dateStorage` option; src/core/dialect-types.ts)
			dateStorage: Config extends { dateStorage: "integer" } ? "integer" : "text"
		}
	: {
			// SCHEMA-27: PostgreSQL has `public` from the start; another `defaultSchema` still needs CREATE SCHEMA
			defaultSchema: DS
			// #102 applies here too: the mapped form depends on `DS` (a plain literal costs far more instantiations per step)
			schemas: { [K in "public" | (DS & never)]: JsqlCreateSchema }
		}

/** The schema a chain starts with when `sqlMigrations` gets no `defaultSchema`: SQLite `main`, PostgreSQL `public`. */
export type DefaultSchemaOf<Config extends DriverConfig> = Dialects[Config["dialect"]]["initialSchemas"] extends "main"
	? "main"
	: "public"

/**
 * SQLT-25: SQLite has no schemas, only `main` and `temp`; any other `defaultSchema` is a compile error on
 * `defaultSchema` at `sqlMigrations` (code 4108). Not checked for a driver without one dialect (DSEL-8 says that).
 */
export type RequireSqliteDefaultSchema<D, DS extends string> =
	D extends SqlDriver<infer Config extends DriverConfig>
		? Dialects[Config["dialect"]]["initialSchemas"] extends "main"
			? DS extends "main" | "temp"
				? {}
				: { defaultSchema: FormatError<Errors["SQLITE_HAS_NO_SCHEMAS_DEFAULT_SCHEMA"], []> }
			: {}
		: {}

/** FN-44: a wrong declaration of the `functions` map is an error on that property. */
export type RequireValidFunctionMap<D, F> =
	D extends SqlDriver<infer Config extends DriverConfig>
		? FunctionMapError<F, Config["dialect"]> extends infer E extends DbtyperErrorShape
			? { functions: E }
			: {}
		: {}

/** The database of a chain: `query` / `stream` always, `querySync` / `streamSync` with a synchronous driver (SQLT-83). */
export type DataBase<Db extends JsqlDatabaseShape, Config extends DriverConfig> = DataBaseAsync<Db, Config> &
	SyncMethodsOf<Db, Config> &
	WithSchemaOf<Db, Config>

/**
 * RUN-53, RUN-59: `withSchema` exists where the dialect has a schema placeholder (PostgreSQL): a database of the same
 * type whose SQL addresses the schema `name` (src/core/runtime-schema.ts); without one (SQLite) there is no such property.
 */
type WithSchemaOf<Db extends JsqlDatabaseShape, Config extends DriverConfig> = [
	Dialects[Config["dialect"]]["schemaPlaceholder"],
] extends [never]
	? {}
	: { withSchema(name: string): DataBase<Db, Config> }

/**
 * The part of {@link DataBase} every database has; exported so a declaration emit can name it (#312). RUN-26, RUN-33,
 * RUN-34: `transaction(options, fn)` with the options of the chain's dialect; `transaction(fn)` comes from
 * {@link TransactionOf}, which a database also is (RUN-28).
 */
export type DataBaseAsync<Db extends JsqlDatabaseShape, Config extends DriverConfig> = TransactionOf<Db, Config> & {
	transaction<R>(
		options: TransactionOptionsOf<Config>,
		fn: (tx: TransactionOf<Db, Config>) => R | PromiseLike<R>,
	): Promise<R>
	migrations: readonly MigrationExport[]
	defaultSchema: string
	/** JSON-9: the `jsonTypes` object passed to `sqlMigrations`, as passed (`undefined` without one); dbtyper never reads it. */
	readonly jsonTypes: unknown
}

/**
 * RUN-27: the `tx` of `db.transaction(fn)`: `query`, `stream`, `queryUntyped`, `streamUntyped` typed exactly as on the
 * database, and `transaction(fn)`, a nested transaction (a savepoint) without options (RUN-31). Every database is one
 * too, so code taking it runs inside or outside a transaction (RUN-28: `Queryable`, `Transaction` of src/index.ts).
 */
export type TransactionOf<Db extends JsqlDatabaseShape, Config extends DriverConfig> = {
	__db(): { [K in keyof Db]: Db[K] }
	__config(): { [K in keyof Config]: Config[K] }

	// The check types of query, stream and apply sit in NoInfer (#279): `Stmt` is inferred from the argument alone.
	// Without it a completion request inside the string makes TypeScript infer from the parameter type into itself
	// and walk the whole generic parser (12.97M instantiations, 15-20 s in the editor; DECISIONS #279).

	/**
	 * Execute any valid SQL statement. Returns typed array for SELECT/RETURNING, `[]` for other statements (CORE-13).
	 */
	query<Stmt extends string>(
		statement: Stmt extends NoInfer<
			CheckSqlValid<ParamsDriverConfig<Config, null>, Db, ParsedSql<Stmt>, EmptyExpressionParams>
		>
			? RequireLiteralSql<Stmt> // RUN-51
			: NoInfer<CheckSqlValid<ParamsDriverConfig<Config, null>, Db, ParsedSql<Stmt>, EmptyExpressionParams>>,
	): Promise<QueryReturnType<ParamsDriverConfig<Config, null>, Db, ParsedSql<Stmt>, EmptyExpressionParams>>

	query<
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
	): Promise<
		QueryReturnType<
			ParamsDriverConfig<Config, ParamsValues>,
			Db,
			ParsedSql<Stmt>,
			QueryParams<Config, Db, ParsedSql<Stmt>, ParamsValues>
		>
	>

	queryUntyped(statement: string, params?: Record<string, unknown>): Promise<Array<Record<string, unknown>>>

	/**
	 * Row-by-row iteration. Requires SELECT or RETURNING statements.
	 */
	stream<Stmt extends string>(
		statement: Stmt extends NoInfer<
			CheckSqlValidForStream<ParamsDriverConfig<Config, null>, Db, ParsedSql<Stmt>, EmptyExpressionParams>
		>
			? RequireLiteralSql<Stmt> // RUN-51
			: NoInfer<
					CheckSqlValidForStream<ParamsDriverConfig<Config, null>, Db, ParsedSql<Stmt>, EmptyExpressionParams>
				>,
	): Promise<
		AsyncIterable<SqlSelectRowObject<ParamsDriverConfig<Config, null>, Db, ParsedSql<Stmt>, EmptyExpressionParams>>
	>

	stream<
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
	): Promise<
		AsyncIterable<
			SqlSelectRowObject<
				ParamsDriverConfig<Config, ParamsValues>,
				Db,
				ParsedSql<Stmt>,
				QueryParams<Config, Db, ParsedSql<Stmt>, ParamsValues>
			>
		>
	>

	streamUntyped(statement: string, params?: Record<string, unknown>): Promise<AsyncIterable<Record<string, unknown>>>

	/** RUN-26, RUN-31: `fn(tx)` in a transaction (on a `tx`: in a savepoint); resolves to what `fn` resolves to. */
	transaction<R>(fn: (tx: TransactionOf<Db, Config>) => R | PromiseLike<R>): Promise<R>
}

/** RUN-28: the type of the `tx` of `db.transaction` (`Transaction<typeof db>`). */
export type Transaction<D> = D extends DataBase<infer Db, infer Config> ? TransactionOf<Db, Config> : never

/** RUN-28: what both `db` and each of its transactions satisfy (`Queryable<typeof db>`). */
export type Queryable<D> = Transaction<D>

// Public entry of the database API; the parts live in sql-driver.ts, sql-migrations.ts and sql-query-types.ts.
export { createDriver } from "./sql-driver.ts"
export type { DriverConfig, DriverTransactionOptions, SqlDriver, SqlDriverParams } from "./sql-driver.ts"
export { migration, sqlMigrations } from "./sql-migrations.ts"
export { jsonType, parseJsonText, type JsonText } from "./json-types.ts"
export type { JsonValue } from "./json-value.ts"
export type { CheckedSql, GetApplyError, GetQueryError, GetStreamError, QueryRow } from "./sql-query-types.ts"
export type { GetEffectError } from "./sql-migrations-effect.ts"
