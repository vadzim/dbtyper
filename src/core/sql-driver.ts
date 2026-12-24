import type {
	ApplyAllowedQueryParams,
	LexerFeatures,
	LexerIndexedQueryParams,
	LexerNamedQueryParams,
} from "../lexer/sql-lexer.ts"
import type { DialectName, IsSingle } from "./dialect.ts"
import type { LastOf } from "./type-utils.ts"
import type { SqlScanRules } from "./sql-text-scanner.ts"

/**
 * Positional PostgreSQL parameters (`$1`, `$2`, …), or a `:name` map — interpreted by drivers such as
 * `postgresSqlDriver`.
 */
export type SqlDriverParams = readonly unknown[] | Record<string, unknown>

/**
 * The `options` a driver's `transaction` gets: exactly what the user passed to `db.transaction` (RUN-33, RUN-34),
 * `undefined` when none (RUN-40), and always `undefined` for a savepoint.
 */
export type DriverTransactionOptions = Readonly<Record<string, unknown>> | undefined

/**
 * Type-level description of a driver. `dialect` decides how every migration and query of a chain is parsed
 * (DSEL-1, DSEL-3; src/core/dialect.ts); `syntax` lists the lexer features the driver binds (parameter styles,
 * dollar strings); `scalarTypes` maps SQL type names to TypeScript types.
 */
export type DriverConfig = {
	dialect: DialectName
	syntax: LexerFeatures
	scalarTypes: Record<string, unknown>
	/** Types accepted as parameter VALUES per SQL type, where they differ from the row types (SQLT-32). */
	paramTypes?: Record<string, unknown>
	/** The driver runs only the first statement of a text: a second one in `query` / `stream` is an error (#156). */
	singleStatement?: true | undefined
	/**
	 * The driver binds an `undefined` value as NULL (verified by running: better-sqlite3, node:sqlite, pg; postgres.js
	 * throws UNDEFINED_VALUE): where `null` is accepted for a parameter, `undefined` is too (CORE-6, CORE-Q12, #333).
	 */
	bindsUndefinedAsNull?: true | undefined
	/**
	 * The driver runs a statement synchronously and has `querySync` (and may have `streamSync`): the database then
	 * gets `querySync` / `streamSync` (SQLT-83, SQLT-Q23). The built-in SQLite drivers set it; PostgreSQL drivers do not.
	 */
	synchronous?: true | undefined
	/**
	 * CACHE-5, #457: names the dialect and `scalarTypes` map, so that chains of drivers with the same name share the
	 * type-level schema cache (src/core/schema-cache.ts); two configs with one name must have the same map. The
	 * built-in drivers set it; a driver without one is never cached.
	 */
	typeMapName?: string | undefined
}

/** What `createDriver` accepts: a config that may lack `dialect`; `sqlMigrations` then rejects the driver (DSEL-8). */
export type DriverConfigDraft = Omit<DriverConfig, "dialect"> & { dialect?: DialectName }

/**
 * The driver config with only the parameter style the call's values allow. `syntax` is replaced, not intersected:
 * a driver whose syntax is only parameter styles (SQLite) would otherwise reduce the whole config to `never`.
 */
export type ParamsDriverConfig<Config extends DriverConfig, ParamsValues, ForQuery extends boolean = true> = {
	dialect: Config["dialect"]
	scalarTypes: Config["scalarTypes"]
	/** `false` for a migration (`apply`), which has no parameters argument (the missing-argument hint of 1007, PARAM-Q2). */
	forQuery: ForQuery
	/**
	 * Kept only for `query` / `stream` (`ForQuery`): a driver that runs only the first statement of a text
	 * (node:sqlite) makes a second statement a compile error there (STMT-Q5, #156, via {@link ParserSyntaxOf});
	 * migrations (`apply`) are not run by the driver and pass `false`.
	 */
	singleStatement: ForQuery extends true ? Config["singleStatement"] : undefined
	syntax: ApplyAllowedQueryParams<
		Config["syntax"],
		ParamsValues extends null | undefined
			? never
			: ParamsValues extends readonly unknown[]
				? LexerIndexedQueryParams
				: LexerNamedQueryParams
	>
}

export type SqlDriver<Config extends DriverConfigDraft> = {
	/**
	 * Type-only brand (never set at runtime): carries `Config` structurally, so `GetDriverConfig` infers it through
	 * any alias (`PostgresSqlDriver`, `SqliteSqlDriver`) and not only from a direct `SqlDriver<…>` reference (#225).
	 */
	readonly __config?: Config
	/** The schema a chain starts with when `sqlMigrations` gets no `defaultSchema` (SQLT-25: SQLite `main`; absent: `public`). */
	readonly defaultSchema?: string
	/** The lexical rules of the driver's SQL text (src/core/sql-text-scanner.ts; RUN-54); absent: PostgreSQL's. */
	readonly scanRules?: SqlScanRules
	query(sql: string, params?: SqlDriverParams): Promise<Array<unknown>>
	stream?(sql: string, params?: SqlDriverParams): Promise<AsyncIterable<unknown>>
	/** SQLT-83: runs the statement at once and returns its rows (`[]` for a statement without rows). */
	querySync?(sql: string, params?: SqlDriverParams): Array<unknown>
	/** SQLT-83: row-by-row iteration without promises; without it `streamSync` iterates the rows of `querySync`. */
	streamSync?(sql: string, params?: SqlDriverParams): Iterable<unknown>
	/**
	 * RUN-40: runs `fn(txDriver)` in a transaction of the client: commits when `fn` resolves, rolls back when it rejects,
	 * and settles as `fn` did (or with the error of BEGIN / COMMIT). `txDriver` is bound to that transaction; its own
	 * `transaction(undefined, fn)` makes a savepoint. Without it `db.transaction` rejects (RUN-Q9).
	 */
	transaction?<R>(options: DriverTransactionOptions, fn: (txDriver: SqlDriver<Config>) => Promise<R>): Promise<R>
}

/** The sync methods a driver whose config says `synchronous: true` must have (SQLT-83). */
type SyncDriverMethods<Config extends DriverConfigDraft> = Config extends { synchronous: true }
	? {
			querySync(sql: string, params?: SqlDriverParams): Array<unknown>
			streamSync?(sql: string, params?: SqlDriverParams): Iterable<unknown>
		}
	: {}

export type GetDriverConfig<S extends SqlDriver<DriverConfigDraft>> =
	S extends SqlDriver<infer Driver> ? (Driver extends DriverConfig ? Driver : never) : never

/** `"postgres" or "sqlite"`: the names of the dialects there are, for the messages below. */
type DialectNames = JoinOr<DialectName>

type JoinOr<U extends string, Last extends string = LastName<U>> = [U] extends [never]
	? never
	: [Exclude<U, Last>] extends [never]
		? `"${Last}"`
		: `${JoinCommas<Exclude<U, Last>>} or "${Last}"`

type JoinCommas<U extends string, Last extends string = LastName<U>> = [Exclude<U, Last>] extends [never]
	? `"${Last}"`
	: `${JoinCommas<Exclude<U, Last>>}, "${Last}"`

/** One member of a union of strings (`LastOf` of type-utils.ts, narrowed to a string). */
type LastName<U extends string> = LastOf<U> extends infer L extends string ? L : never

/**
 * DSEL-8: a driver whose config declares no single dialect is a compile error on `driver` at `sqlMigrations`.
 */
export type RequireDriverDialect<D> =
	D extends SqlDriver<infer Config>
		? Config extends { dialect: infer Dialect extends DialectName }
			? IsSingle<Dialect> extends true
				? {}
				: { driver: `error: the driver must declare one dialect, ${DialectNames} (DSEL-8)` }
			: {
					driver: `error: the driver declares no dialect; add dialect: ${DialectNames} to its config (DSEL-8)`
				}
		: {}

/**
 * Wraps query/stream functions as a {@link SqlDriver}. `Config` declares the driver's `dialect`
 * (`"postgres"` or `"sqlite"`, DSEL-8), its lexer `syntax` features and its `scalarTypes` map. A config with
 * `synchronous: true` also needs `querySync` (and may give `streamSync`): the database then has them (SQLT-83).
 * A driver that gives `transaction` makes `db.transaction` work (RUN-40).
 */
export function createDriver<Config extends DriverConfigDraft>(
	methods: {
		readonly defaultSchema?: string
		readonly scanRules?: SqlScanRules
		query(sql: string, params?: SqlDriverParams): Promise<Array<unknown>>
		stream?(sql: string, params?: SqlDriverParams): Promise<AsyncIterable<unknown>>
		transaction?<R>(options: DriverTransactionOptions, fn: (txDriver: SqlDriver<Config>) => Promise<R>): Promise<R>
	} & SyncDriverMethods<Config>,
) {
	return methods as SqlDriver<Config>
}
