import { addSyncMethods } from "./sql-database-sync.ts"
import type { JsqlDatabaseShape } from "./jsql-shapes.ts"
import type { FlattenedJsqlDatabase } from "./flattened-database.ts"
import type { ParsedSql } from "./sql-query-types.ts"
import type { EmptyExpressionParams } from "../parser/parse-expression-ast.ts"
import type { JsonTypesConfig, JsonTypesThis, WithJsonTypes } from "./json-types.ts"
import type {
	DriverConfig,
	DriverConfigDraft,
	GetDriverConfig,
	ParamsDriverConfig,
	RequireDriverDialect,
	SqlDriver,
} from "./sql-driver.ts"
import type { SqlFunctionDeclarations, WithFunctionMap } from "./sql-functions.ts"
import { driverStream } from "./stream-requires-rows.ts"
import { assertNotInside, databaseTransaction, type TransactionImpl } from "./transaction.ts"
import { quoteSchemaName, replaceSchemaPlaceholder } from "./runtime-schema.ts"
import { POSTGRES_SCAN_RULES } from "./sql-text-scanner.ts"
import type { CheckSqlValid, RequireLiteralSql } from "./sql-query-types.ts"
import type { CheckEffect, EffectSchema } from "./sql-migrations-effect.ts"
import type {
	CacheCursor,
	CacheDatabase,
	CacheHitKey,
	CacheStep,
	CacheMissStep,
	CacheResolve,
	CacheStart,
	CacheStopCursor,
} from "./schema-cache.ts"
import type {
	DataBase,
	DefaultSchemaOf,
	InitialDatabase,
	RequireSqliteDefaultSchema,
	RequireValidFunctionMap,
	SqlDatabaseConfig,
} from "./sql-database.ts"

/**
 * `C`: the chain's place in the type-level schema cache (src/core/schema-cache.ts, CACHE-4); `never` without one.
 * `apply` has two overloads (ERR-32, ERR-Q21): a step the cache holds, and a step checked in full; an error is
 * TS2769 with the second overload's text.
 */
export interface SqlMigrations<
	Db extends JsqlDatabaseShape,
	Config extends DriverConfig,
	C extends CacheCursor = never,
> {
	// A step the cache holds (no parse, no check). When no overload matches, TypeScript types the call by this first one, with
	// `Source` the argument; `CacheStep` then gives what the second gives, so an error leaves the chain as without a cache.
	apply<Source extends string>(
		statement: [Source] extends [CacheHitKey<C>] ? Source : never,
		name?: string,
	): CacheStep<Db, Config, C, Source>
	// NoInfer: see DataBase.query in sql-database.ts (#279).
	apply<Source extends string>(
		statement: Source extends NoInfer<
			CheckSqlValid<
				ParamsDriverConfig<Config, null, false>,
				CacheResolve<Db, Config, C>,
				ParsedSql<Source>,
				EmptyExpressionParams
			>
		>
			? RequireLiteralSql<Source> // RUN-51
			: NoInfer<
					CheckSqlValid<
						ParamsDriverConfig<Config, null, false>,
						CacheResolve<Db, Config, C>,
						ParsedSql<Source>,
						EmptyExpressionParams
					>
				>,
		name?: string,
	): CacheMissStep<Db, Config, C, Source>
	/**
	 * SCHEMA-33, RUN-42: an untyped migration step: `statement` (any string) is never parsed and goes to the runner
	 * unchanged (RUN-43); the schema changes only by `effect`, DDL in the chain's dialect that is parsed and never run
	 * (SCHEMA-34, SCHEMA-35); without `effect` it stays as it is.
	 */
	applyUntyped<Effect extends string = never>(
		statement: string,
		options?: {
			effect?: Effect extends CheckEffect<Config, CacheResolve<Db, Config, C>, Effect>
				? Effect
				: CheckEffect<Config, CacheResolve<Db, Config, C>, Effect>
			name?: string
		},
	): SqlMigrations<
		EffectSchema<Config, CacheResolve<Db, Config, C>, Effect>,
		Config,
		CacheStopCursor<C, CacheResolve<Db, Config, C>>
	>
	/**
	 * SCHEMA-36, RUN-42: a types-only step: `effect` changes the schema as in `applyUntyped`, and no SQL is recorded
	 * or run; a chain that starts with one starts from a declared current schema (adopting from a dump).
	 */
	declare<Effect extends string>(
		effect: Effect extends CheckEffect<Config, CacheResolve<Db, Config, C>, Effect>
			? Effect
			: CheckEffect<Config, CacheResolve<Db, Config, C>, Effect>,
	): SqlMigrations<
		EffectSchema<Config, CacheResolve<Db, Config, C>, Effect>,
		Config,
		CacheStopCursor<C, CacheResolve<Db, Config, C>>
	>
	/** JSON-10: a `jsonTypes` key that names no JSON column of the final schema makes this call an error (2408). */
	database(
		this: JsonTypesThis<CacheResolve<Db, Config, C>>,
	): CacheDatabase<
		C,
		DataBase<FlattenedJsqlDatabase<CacheResolve<Db, Config, C>>, Config>,
		CacheResolve<Db, Config, C>
	>
	getDefaultSchema(): string
	/** JSON-9: the `jsonTypes` object passed to `sqlMigrations`, as passed; dbtyper never reads it. */
	readonly jsonTypes: unknown
}

export function sqlMigrations<
	D extends SqlDriver<DriverConfigDraft>,
	const DS extends string = DefaultSchemaOf<GetDriverConfig<D>>,
	J extends JsonTypesConfig = {},
	const F extends SqlFunctionDeclarations = {},
>(
	config: SqlDatabaseConfig<D> & { defaultSchema?: DS; jsonTypes?: J; functions?: F } & RequireDriverDialect<D> &
		RequireSqliteDefaultSchema<D, DS> &
		RequireValidFunctionMap<D, F>,
) {
	// SQLT-25: the type level rejects it; a caller that got past it fails here instead of running on a schema SQLite lacks
	if (
		config.driver.defaultSchema === "main" &&
		config.defaultSchema !== undefined &&
		config.defaultSchema !== "main" &&
		config.defaultSchema !== "temp"
	) {
		throw new Error(`SQLite has no schemas: defaultSchema must be "main" or "temp", got "${config.defaultSchema}"`)
	}
	// The driver names the schema its engine starts with (SQLite `main`, PostgreSQL `public`); the type level says the same.
	const defaultSchema = config.defaultSchema ?? config.driver.defaultSchema ?? "public"
	// JSON-9, RUN-1: the `jsonTypes` map is kept as passed and never read (its type is all that matters); RUN-50: the
	// `functions` map is types only, never read at runtime
	const migrations = new DBMigrations(defaultSchema, null, config.driver as SqlDriver<DriverConfig>, config.jsonTypes)
	const result = migrations as unknown as SqlMigrations<
		WithJsonTypes<FlattenedJsqlDatabase<InitialDatabase<GetDriverConfig<D>, DS> & WithFunctionMap<F>>, J, DS>,
		GetDriverConfig<D>,
		CacheStart<GetDriverConfig<D>, DS, J, F>
	>
	return result
}

export type MigrationExport = {
	source: string
	path: string
}

/** RUN-4: returns the SQL unchanged, its literal type kept; a TypeScript or a JavaScript migration module may call it. */
export function migration<S extends string>(source: S): S {
	return source
}

// use SqlStatementsRecovering instead of SqlStatements to run checks and find errors on syntactically correct sqls, like absent tables

type Migrations = {
	last: MigrationExport
	prev: Migrations | null
}

class DBMigrations {
	constructor(
		defaultSchema: string,
		migrations: Migrations | null = null,
		driver: SqlDriver<DriverConfig>,
		jsonTypes: unknown,
	) {
		this.#migrations = migrations
		this.#defaultSchema = defaultSchema
		this.#driver = driver
		this.jsonTypes = jsonTypes
	}

	/** JSON-9: the `jsonTypes` object as passed to `sqlMigrations` (`undefined` without one); never read. */
	readonly jsonTypes: unknown

	#migrations: Migrations | null
	#defaultSchema: string
	#driver: SqlDriver<DriverConfig>

	apply(statement: string, name: string = ""): DBMigrations {
		return new DBMigrations(
			this.#defaultSchema,
			{ last: { source: statement, path: name }, prev: this.#migrations },
			this.#driver,
			this.jsonTypes,
		)
	}

	// RUN-43: the SQL goes to the runner unchanged; the effect is types only and is never listed or run.
	applyUntyped(statement: string, options: { name?: string } = {}): DBMigrations {
		return this.apply(statement, options.name)
	}

	// SCHEMA-36: types only; no entry in `migrations`.
	declare(_effect: string): DBMigrations {
		return new DBMigrations(this.#defaultSchema, this.#migrations, this.#driver, this.jsonTypes)
	}

	getDefaultSchema(): string {
		return this.#defaultSchema
	}

	#getMigrations() {
		const result: MigrationExport[] = []
		let current = this.#migrations
		while (current) {
			result.push(current.last)
			current = current.prev
		}
		result.reverse()
		return result
	}

	database() {
		const migrations = this.#getMigrations()
		return new DataBaseImpl(migrations, this.#defaultSchema, this.#driver, this.jsonTypes)
	}
}

class DataBaseImpl {
	/**
	 * `written`: the migrations as written (with the placeholder); `schema`: the quoted name of `withSchema` (RUN-53),
	 * `null` on a database not from `withSchema`. `migrations` are `written` with the name in place (RUN-55).
	 */
	constructor(
		written: readonly MigrationExport[],
		defaultSchema: string,
		dbInterface: SqlDriver<DriverConfig>,
		jsonTypes: unknown,
		schema: string | null = null,
	) {
		this.#written = written
		this.defaultSchema = defaultSchema
		this.dbInterface = dbInterface
		this.#schema = schema
		this.jsonTypes = jsonTypes
		this.migrations = schema === null ? written : written.map(m => ({ ...m, source: this.#sent(m.source) }))
		addSyncMethods(this, dbInterface, statement => {
			assertNotInside(dbInterface) // RUN-37: a sync call throws
			return this.#sent(statement)
		}) // SQLT-83
	}

	/** JSON-9: the `jsonTypes` object of the chain, as passed; never read. */
	readonly jsonTypes: unknown

	#written: readonly MigrationExport[]
	#schema: string | null

	/** RUN-54, RUN-57: the SQL as the driver gets it (UX-9: unchanged unless it has the schema placeholder). */
	#sent(statement: string): string {
		return replaceSchemaPlaceholder(statement, this.dbInterface.scanRules ?? POSTGRES_SCAN_RULES, this.#schema)
	}

	/** RUN-53, RUN-55, RUN-56: a new database on the schema `name`; `this` is unchanged, a second call replaces the name. */
	withSchema(name: string): DataBaseImpl {
		return new DataBaseImpl(
			this.#written,
			this.defaultSchema,
			this.dbInterface,
			this.jsonTypes,
			quoteSchemaName(name),
		)
	}

	async query(statement: string, params?: Record<string, unknown>): Promise<Array<unknown>> {
		assertNotInside(this.dbInterface) // RUN-37
		return await this.dbInterface.query(this.#sent(statement), params)
	}

	async stream(statement: string, params?: Record<string, unknown>): Promise<AsyncIterable<unknown>> {
		assertNotInside(this.dbInterface) // RUN-37
		return await driverStream(this.dbInterface, this.#sent(statement), params)
	}

	/** RUN-26, RUN-33, RUN-34, RUN-40: src/core/transaction.ts; `tx` replaces the placeholder as this database (RUN-27). */
	transaction(optionsOrFn: unknown, fn?: (tx: TransactionImpl) => unknown): Promise<unknown> {
		return databaseTransaction(this.dbInterface, statement => this.#sent(statement), optionsOrFn, fn)
	}

	queryUntyped(statement: string, params?: Record<string, unknown>): Promise<Array<Record<string, unknown>>> {
		return this.query(statement, params) as Promise<Array<Record<string, unknown>>> // driver rows are row objects
	}

	async streamUntyped(
		statement: string,
		params?: Record<string, unknown>,
	): Promise<AsyncIterable<Record<string, unknown>>> {
		return (await this.stream(statement, params)) as AsyncIterable<Record<string, unknown>>
	}

	migrations: readonly MigrationExport[]
	defaultSchema: string
	dbInterface: SqlDriver<DriverConfig>
}
