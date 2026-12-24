import { addSyncMethods } from "./sql-database-sync.ts"
import type { JsqlDatabaseShape, JsqlSchemaShape, JsqlDataShape } from "./jsql-shapes.ts"
import type { ParsedSql } from "./sql-query-types.ts"
import type { EmptyExpressionParams } from "../parser/parse-expression-ast.ts"
import type { ApplyStatements } from "../parser/parse-sql-statement.ts"
import type { ParserSyntaxOf } from "./dialect.ts"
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
	DataBase,
	DefaultSchemaOf,
	InitialDatabase,
	RequireSqliteDefaultSchema,
	RequireValidFunctionMap,
	SqlDatabaseConfig,
} from "./sql-database.ts"

export interface SqlMigrations<Db extends JsqlDatabaseShape, Config extends DriverConfig> {
	// NoInfer: see DataBase.query in sql-database.ts (#279).
	apply<Source extends string>(
		statement: Source extends NoInfer<
			CheckSqlValid<ParamsDriverConfig<Config, null, false>, Db, ParsedSql<Source>, EmptyExpressionParams>
		>
			? RequireLiteralSql<Source> // RUN-51
			: NoInfer<
					CheckSqlValid<ParamsDriverConfig<Config, null, false>, Db, ParsedSql<Source>, EmptyExpressionParams>
				>,
		name?: string,
	): SqlMigrations<
		// Not flattened here: flattening maps the whole schema again at every step, so a chain would cost quadratic
		// time; `database()` flattens once.
		ApplyStatements<
			Db,
			ParsedSql<Source>,
			EmptyExpressionParams,
			ParserSyntaxOf<ParamsDriverConfig<Config, null, false>>
		>[0],
		Config
	>
	/**
	 * SCHEMA-33, RUN-42: an untyped migration step: `statement` (any string) is never parsed and goes to the runner
	 * unchanged (RUN-43); the schema changes only by `effect`, DDL in the chain's dialect that is parsed and never run
	 * (SCHEMA-34, SCHEMA-35); without `effect` it stays as it is.
	 */
	applyUntyped<Effect extends string = never>(
		statement: string,
		options?: {
			effect?: Effect extends CheckEffect<Config, Db, Effect> ? Effect : CheckEffect<Config, Db, Effect>
			name?: string
		},
	): SqlMigrations<EffectSchema<Config, Db, Effect>, Config>
	/**
	 * SCHEMA-36, RUN-42: a types-only step: `effect` changes the schema as in `applyUntyped`, and no SQL is recorded
	 * or run; a chain that starts with one starts from a declared current schema (adopting from a dump).
	 */
	declare<Effect extends string>(
		effect: Effect extends CheckEffect<Config, Db, Effect> ? Effect : CheckEffect<Config, Db, Effect>,
	): SqlMigrations<EffectSchema<Config, Db, Effect>, Config>
	/** JSON-10: a `jsonTypes` key that names no JSON column of the final schema makes this call an error (2408). */
	database(this: JsonTypesThis<Db>): DataBase<FlattenedJsqlDatabase<Db>, Config>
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
		GetDriverConfig<D>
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

/** Removes index-signature keys so quick info does not show `[x: string]: …` for every map. */
type NonIndexKey<K extends PropertyKey> = string extends K
	? never
	: number extends K
		? never
		: symbol extends K
			? never
			: K

/**
 * Pretty-printed `JsqlDatabaseShape` for IDE hints: homomorphic mapped types keep index keys from
 * `schemas` / `sets` / `columns`; remapping with {@link NonIndexKey} drops those keys.
 */
type FlattenedJsqlDatabase<Db extends JsqlDatabaseShape> = {
	defaultSchema: Db["defaultSchema"]
	schemas: Db["schemas"] extends infer Schemas
		? {
				[SKey in keyof Schemas as NonIndexKey<SKey>]: Schemas[SKey] extends infer Schema extends JsqlSchemaShape
					? {
							sets: Schema["sets"] extends infer Sets
								? {
										[
											TKey in keyof Sets as NonIndexKey<TKey>
										]: Sets[TKey] extends infer Table extends JsqlDataShape
											? {
													kind: Table["kind"]
													columns: Table["columns"] extends infer Columns
														? {
																[CK in keyof Columns as NonIndexKey<CK>]: Columns[CK]
															} extends infer Flat
															? // #340: `keyof` of a mapped type with an `as` clause is not cached: TypeScript runs
																// the clause for every column again on each `keyof` (every column lookup of every
																// query, ~700 instantiations a query). A plain homomorphic copy answers `keyof` from its
																// constraint, computed once. Written inline, not as an alias, so hovers do not change.
																{ [K in keyof Flat]: Flat[K] }
															: never
														: never
													column_facts: Table["column_facts"] extends infer ColumnFacts
														? [keyof ColumnFacts] extends [never]
															? {}
															: {
																	[
																		FK in keyof ColumnFacts as NonIndexKey<FK>
																	]: ColumnFacts[FK]
																}
														: never
													constraints: Table["constraints"] extends infer Constraints
														? [keyof Constraints] extends [never]
															? {}
															: {
																	[
																		CKe in keyof Constraints as NonIndexKey<CKe>
																	]: Constraints[CKe]
																}
														: never
												} & (Table extends { rowid_table: true } ? { rowid_table: true } : {}) &
													(Table extends { rowid_alias: infer A extends string }
														? { rowid_alias: A }
														: {}) &
													// #150, #151: declaration order and SQLite spellings
													(Table extends { order: infer O } ? { order: O } : {}) &
													(Table extends { spelled: infer Sp } ? { spelled: Sp } : {}) &
													// CORE-15, SEL-27: the primary key
													(Table extends { primary_key: infer Pk }
														? { primary_key: Pk }
														: {}) &
													// SQLT-74: the index names (INDEXED BY)
													(Table extends { indexes: infer Ix } ? { indexes: Ix } : {}) &
													(Table extends { user_types: infer U } ? { user_types: U } : {}) &
													// PGT-49: partitions
													(Table extends { partitions: infer Pa } ? { partitions: Pa } : {}) &
													(Table extends { partition_of: infer Po }
														? { partition_of: Po }
														: {}) &
													(Table extends { partition_key: infer Pk2 }
														? { partition_key: Pk2 }
														: {}) &
													// SCHEMA-17, #315, #419: what each view column reads, follows, is named after
													(Table extends { view_columns: infer L }
														? { view_columns: L }
														: {}) &
													// SQLT-86, #427: the facts it no longer reads by
													(Table extends { gone: infer Go } ? { gone: Go } : {}) &
													(Table extends { lacks: infer La } ? { lacks: La } : {}) &
													// SQLT-86: why a SQLite view no longer reads
													(Table extends { broken: infer Br } ? { broken: Br } : {}) &
													// #422: and the reason it blocks later ALTERs (3915)
													(Table extends { blocks: infer Bl } ? { blocks: Bl } : {}) &
													// SQLT-86, #419: and the views it reads, which fail it too
													(Table extends { uses: infer Us } ? { uses: Us } : {}) &
													// SQLT-58: an FTS5 table and the name of its table-name column
													(Table extends { fts5: infer F } ? { fts5: F } : {})
											: never
									}
								: never
							types: Schema["types"] extends infer Types
								? {
										[TKey in keyof Types as NonIndexKey<TKey>]: Types[TKey]
									}
								: {}
						} & (Schema extends { sets_order: infer O } ? { sets_order: O } : {}) // SEL-9: declaration order
					: never
			}
		: never
} & (Db extends { dialect: infer D } ? { dialect: D } : {}) &
	(Db extends { dateStorage: infer S } ? { dateStorage: S } : {}) &
	// PGT-55: the extensions CREATE EXTENSION made known, for the operators and functions of queries (PGT-57, PGT-59)
	(Db extends { extensions: infer X } ? { extensions: X } : {}) &
	// FN-36, FN-47: the declared functions (the map, and those CREATE FUNCTION declared)
	(Db extends { functionMap: infer M } ? { functionMap: M } : {}) &
	(Db extends { functions: infer Fns } ? { functions: Fns } : {})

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
