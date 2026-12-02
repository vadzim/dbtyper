import { dirname, sep } from "node:path"
import { fileURLToPath } from "node:url"

import type { JsqlDatabaseShape, JsqlSchemaShape, JsqlDataShape } from "./jsql-shapes.ts"
import type { EmptyExpressionParams } from "../parser/parse-expression.ts"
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
import { STREAM_REQUIRES_ROWS_MESSAGE } from "./stream-requires-rows.ts"
import type { CheckSqlValid, RequireLiteralSql } from "./sql-query-types.ts"
import type {
	DataBase,
	DefaultSchemaOf,
	InitialDatabase,
	RequireSqliteDefaultSchema,
	SqlDatabaseConfig,
} from "./sql-database.ts"

export interface SqlMigrations<Db extends JsqlDatabaseShape, Config extends DriverConfig> {
	// NoInfer: see DataBase.query in sql-database.ts (#279).
	apply<Source extends string>(
		statement: Source extends NoInfer<
			CheckSqlValid<ParamsDriverConfig<Config, null, false>, Db, Source, EmptyExpressionParams>
		>
			? RequireLiteralSql<Source> // RUN-51
			: NoInfer<CheckSqlValid<ParamsDriverConfig<Config, null, false>, Db, Source, EmptyExpressionParams>>,
		name?: string,
	): SqlMigrations<
		// Not flattened here: flattening maps the whole schema again at every step, so a chain would cost quadratic
		// time; `database()` flattens once.
		ApplyStatements<Db, Source, EmptyExpressionParams, ParserSyntaxOf<ParamsDriverConfig<Config, null, false>>>[0],
		Config
	>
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
>(
	config: SqlDatabaseConfig<D> & { defaultSchema?: DS; jsonTypes?: J } & RequireDriverDialect<D> &
		RequireSqliteDefaultSchema<D, DS>,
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
	// JSON-9, RUN-1: the map is kept as passed and never read (its type is all that matters)
	const migrations = new DBMigrations(defaultSchema, null, config.driver as SqlDriver<DriverConfig>, config.jsonTypes)
	const result = migrations as unknown as SqlMigrations<
		WithJsonTypes<FlattenedJsqlDatabase<InitialDatabase<GetDriverConfig<D>, DS>>, J, DS>,
		GetDriverConfig<D>
	>
	return result
}

export type MigrationExport = {
	source: string
	path: string
}

const DBTYPER_DIR = dirname(dirname(fileURLToPath(import.meta.url)))

/**
 * RUN-4: the file of the first stack frame outside dbtyper (its `src/` or `dist/` folder). Reads frames with and
 * without parentheses (`at f (file:///a.mjs:1:2)`, `at /a.js:1:2`, `at async f (...)`), file URLs and plain paths,
 * any extension; skips `node:` internals. Returns undefined when no such frame exists.
 */
export function migrationCallerFile(stack: string, ownDir: string = DBTYPER_DIR): string | undefined {
	for (const line of stack.split("\n")) {
		const match = /^\s*at (?:.*? \()?(.*?):\d+:\d+\)?\s*$/.exec(line)
		if (match === null) {
			continue
		}
		let file = match[1]!
		if (file.startsWith("node:")) {
			continue
		}
		if (file.startsWith("file://")) {
			try {
				file = fileURLToPath(file)
			} catch {
				continue
			}
		}
		if (file.startsWith(ownDir + sep)) {
			continue
		}
		return file
	}
	return undefined
}

export function migration<S extends string>(source: S): S {
	if (process.env.DBTYPER_TEST_MIGRATIONS) {
		const caller = migrationCallerFile(new Error().stack ?? "")
		if (caller !== undefined && !/\.[mc]?js$/.test(caller)) {
			throw new Error(
				"migration() should be called from a JavaScript file while running tests to test that dbtyper works with js",
			)
		}
	}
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
															}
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
													(Table extends { user_types: infer U } ? { user_types: U } : {})
											: never
									}
								: never
							types: Schema["types"] extends infer Types
								? {
										[TKey in keyof Types as NonIndexKey<TKey>]: Types[TKey]
									}
								: {}
						}
					: never
			}
		: never
} & (Db extends { dialect: infer D } ? { dialect: D } : {})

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
	constructor(
		migrations: readonly MigrationExport[],
		defaultSchema: string,
		dbInterface: SqlDriver<DriverConfig>,
		jsonTypes: unknown,
	) {
		this.migrations = migrations
		this.defaultSchema = defaultSchema
		this.dbInterface = dbInterface
		this.jsonTypes = jsonTypes
	}

	/** JSON-9: the `jsonTypes` object of the chain, as passed; never read. */
	readonly jsonTypes: unknown

	query(statement: string, params?: Record<string, unknown>): Promise<Array<unknown>> {
		return this.dbInterface.query(statement, params)
	}

	async stream(statement: string, params?: Record<string, unknown>): Promise<AsyncIterable<unknown>> {
		const db = this.dbInterface

		if (db.stream !== undefined) {
			return await db.stream(statement, params)
		}

		const rows = await db.query(statement, params)

		if (!Array.isArray(rows)) {
			throw new Error(STREAM_REQUIRES_ROWS_MESSAGE)
		}

		return (async function* () {
			yield* rows
		})()
	}

	queryUntyped(statement: string, params?: Record<string, unknown>): Promise<Array<unknown>> {
		return this.query(statement, params)
	}

	async streamUntyped(statement: string, params?: Record<string, unknown>): Promise<AsyncIterable<unknown>> {
		return await this.stream(statement, params)
	}

	migrations: readonly MigrationExport[]
	defaultSchema: string
	dbInterface: SqlDriver<DriverConfig>
}
