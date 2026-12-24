// The type-level schema cache (CACHE-1…CACHE-6, #457). `dbtyper cache` (src/cache/) writes
// node_modules/dbtyper/cache/index.d.ts, which augments `DbtyperSchemaCache` with
//   steps:  a trie of the chain's steps, `{ <node>: { "<SQL of the next migration>": "<next node>" } }`; a chain's root
//           node is its {@link CacheRootKey};
//   states: `{ <node>: <schema after the steps up to node> }`, only the newest schema of each chain, written as
//           `ObjectOf<pairs>` / `TypedSchemaOf` (the form the writers are fast on, #444).
// A chain carries a cursor `C` (a parameter of `SqlMigrations`): `never` (no cache: the chain is checked as before),
// a `CacheHit` (a node of the trie and the cached steps not yet applied to `Db`), or, while `dbtyper cache` runs, a
// `CacheRecord`. The key of a step is its SQL text, so a stale entry can never match another step (CACHE-5).
import type { ApplyStatements } from "../parser/parse-sql-statement.ts"
import type { EmptyExpressionParams } from "../parser/parse-expression-ast.ts"
import type { IsSingle, ParserSyntax, ParserSyntaxOf } from "./dialect.ts"
import type { JsqlDatabaseShape } from "./jsql-shapes.ts"
import type { DriverConfig, ParamsDriverConfig } from "./sql-driver.ts"
import type { SqlMigrations } from "./sql-migrations.ts"
import type { CheckSqlValid, ParsedSql } from "./sql-query-types.ts"

declare global {
	/** CACHE-2: empty as shipped; `dbtyper cache` augments it (see src/core/schema-cache.ts). */
	interface DbtyperSchemaCache {}
	/** The built-in drivers' `scalarTypes` maps by name (src/postgres, src/sqlite): the schema cache key of a chain. */
	interface DbtyperTypeMaps {}
}

type Steps = DbtyperSchemaCache extends { steps: infer S } ? S : {}
type States = DbtyperSchemaCache extends { states: infer S } ? S : {}

type CacheHit<Node extends string, Pending extends readonly string[]> = { node: Node; pending: Pending }
/** `dbtyper cache` only: the chain's valid `apply` steps; `Done` is `false`, or the schema where recording stopped. */
type CacheRecord<Root extends string, Sql extends readonly string[], Done> = { root: Root; sql: Sql; done: Done }
export type CacheCursor = CacheHit<string, readonly string[]> | CacheRecord<string, readonly string[], unknown>

/**
 * What decides a step: the default schema and the date storage (the start, `InitialDatabase`) and the driver's dialect
 * and `scalarTypes` (the only parts of the config an `apply` check reads, 3506). The map is keyed by its name in
 * `DbtyperTypeMaps`, only when it is that very type: a copy with one type changed, a custom `createDriver` map, or a
 * chain with `jsonTypes` or `functions` (more start than the key holds) gets no cursor.
 */
type CacheRootKey<Config extends DriverConfig, DS extends string> = {
	[N in keyof DbtyperTypeMaps]: Same<DbtyperTypeMaps[N], Config["scalarTypes"]> extends true ? N : never
}[keyof DbtyperTypeMaps] extends infer N extends string
	? `${Config["dialect"]} ${N} ${DS} ${Config extends { dateStorage: "integer" } ? "integer" : "text"}`
	: never

/** Identity, not mutual assignability (which `any` and optional members pass). */
type Same<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false

/** The cursor of a new chain (`sqlMigrations`). */
export type CacheStart<Config extends DriverConfig, DS extends string, J, F> = [
	keyof J | keyof F | ([CacheRootKey<Config, DS>] extends [never] ? 0 : never),
] extends [never]
	? IsSingle<CacheRootKey<Config, DS>> extends true
		? DbtyperSchemaCache extends { record: true }
			? CacheRecord<CacheRootKey<Config, DS>, [], false>
			: CacheRootKey<Config, DS> extends infer K extends keyof Steps & string
				? CacheHit<K, []>
				: never
		: never
	: never

/** The SQL texts the cache holds after the cursor's node: the hit overload of `apply` takes only these. */
export type CacheHitKey<C extends CacheCursor> = [C] extends [never]
	? never
	: C extends CacheHit<infer N, readonly string[]>
		? N extends keyof Steps
			? keyof Steps[N] & string
			: never
		: never

/** A step by the first `apply` overload: a cached step, or (no overload matched) the step of the second. */
export type CacheStep<Db extends JsqlDatabaseShape, Config extends DriverConfig, C, Source extends string> = [
	Source,
] extends [CacheHitKey<C & CacheCursor>]
	? CacheHitStep<Db, Config, C, Source>
	: CacheMissStep<Db, Config, C, Source>

/**
 * A step checked in full, from the chain's schema. Not flattened here: flattening maps the whole schema again at every
 * step, so a chain would cost quadratic time; `database()` flattens once.
 */
export type CacheMissStep<Db extends JsqlDatabaseShape, Config extends DriverConfig, C, Source extends string> =
	CacheResolve<Db, Config, C> extends infer R extends JsqlDatabaseShape
		? SqlMigrations<
				ApplyStatements<
					R,
					ParsedSql<Source>,
					EmptyExpressionParams,
					ParserSyntaxOf<ParamsDriverConfig<Config, null, false>>
				>[0],
				Config,
				CacheMissCursor<
					C,
					Source,
					CheckSqlValid<ParamsDriverConfig<Config, null, false>, R, ParsedSql<Source>, EmptyExpressionParams>,
					R
				>
			>
		: never

/** A cached step: no parse and no check (the generator's run checked it); the schema is read when the node has one. */
type CacheHitStep<Db extends JsqlDatabaseShape, Config extends DriverConfig, C, Source extends string> =
	C extends CacheHit<infer N, infer P>
		? Steps[N & keyof Steps][Source & keyof Steps[N & keyof Steps]] extends infer Next extends string
			? Next extends keyof States
				? States[Next] extends infer S extends JsqlDatabaseShape
					? SqlMigrations<S, Config, CacheHit<Next, []>>
					: never
				: SqlMigrations<Db, Config, CacheHit<Next, [...P, Source]>>
			: never
		: never

/** The chain's schema: `Db` with the cursor's pending steps applied (CACHE-5: checked as with no cache from here). */
export type CacheResolve<Db extends JsqlDatabaseShape, Config extends DriverConfig, C> = [C] extends [never]
	? Db
	: C extends CacheHit<string, infer P>
		? P extends []
			? Db
			: Fold<Db, ParserSyntaxOf<ParamsDriverConfig<Config, null, false>>, P>
		: Db

type Fold<Db extends JsqlDatabaseShape, Syntax extends ParserSyntax, P extends readonly string[]> = P extends readonly [
	infer S extends string,
	...infer Rest extends readonly string[],
]
	? Fold<ApplyStatements<Db, ParsedSql<S>, EmptyExpressionParams, Syntax>[0], Syntax, Rest>
	: Db

/** The cursor after a step checked in full: none, or the record with `Source` (valid) or stopped before it. */
type CacheMissCursor<C, Source extends string, Checked, Db> = [C] extends [never]
	? never
	: C extends CacheRecord<infer Root, infer Sql, false>
		? Source extends Checked
			? string extends Source
				? CacheRecord<Root, Sql, Db>
				: CacheRecord<Root, [...Sql, Source], false>
			: CacheRecord<Root, Sql, Db>
		: C extends CacheRecord<string, readonly string[], unknown>
			? C
			: never

/** The cursor after `applyUntyped` / `declare`: none; a record stops there. */
export type CacheStopCursor<C, Db> = [C] extends [never]
	? never
	: C extends CacheRecord<infer Root, infer Sql, false>
		? CacheRecord<Root, Sql, Db>
		: C extends CacheRecord<string, readonly string[], unknown>
			? C
			: never

/**
 * The database of `database()`: `D` itself (the `DataBase` alias kept for hovers and declaration emit), and only
 * while `dbtyper cache` records, `D` with the chain's record, which the generator reads from the type.
 */
export type CacheDatabase<C, D, Db> = [C] extends [never]
	? D
	: C extends CacheRecord<infer Root, infer Sql, infer Done>
		? D & { readonly "dbtyper cache record": { root: Root; sql: Sql; state: [Done] extends [false] ? Db : Done } }
		: D

type RecordOf<V> = V extends { readonly "dbtyper cache record": infer R } ? R : never
type Deep<T> = T extends object ? { [K in keyof T]: Deep<T[K]> } : T

/**
 * `dbtyper cache` only: the record of every database a module exports, as nested plain literals (the generator turns
 * them back into `ObjectOf` text; a type-level rewrite would print `ObjectOf<E, FromEntries<E>>` instead, #444).
 */
export type CacheRecordsOf<M> = {
	[K in keyof M as [RecordOf<M[K]>] extends [never] ? never : K]: Deep<RecordOf<M[K]>>
}
