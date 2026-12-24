// The chain's schema as `database()` gives it to queries and hovers: one flattening pass (src/core/sql-migrations.ts).
import type { JsqlDatabaseShape, JsqlDataShape, JsqlSchemaShape } from "./jsql-shapes.ts"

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
export type FlattenedJsqlDatabase<Db extends JsqlDatabaseShape> = {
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
