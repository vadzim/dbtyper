import type { SqlDriver } from "../core/sql-database.ts"
import type { SqliteDriverConfig } from "./sqlite-type-map.ts"

/** What {@link betterSqlite3Driver} / {@link nodeSqliteDriver} return: a `SqlDriver` of the SQLite config (RUN-20; `Bigint` = big-integer mode, SQLT-4; `SingleStatement` = the driver runs one statement per text, true for both real drivers, #156). */
export type SqliteSqlDriver<Bigint extends boolean = false, SingleStatement extends boolean = true> = SqlDriver<
	SqliteDriverConfig<Bigint, SingleStatement>
>

export {
	betterSqlite3Driver,
	nodeSqliteDriver,
	type BetterSqlite3Like,
	type NodeSqliteLike,
} from "./sqlite-sql-driver.ts"
export type { SqliteDriverConfig as SqliteDriver, SqliteDriverOptions, SqliteTypeMap } from "./sqlite-type-map.ts"
// #312: the config of a driver made with options; a declaration emit of `export const db = …` must name it
export type { SqliteOptionsConfig } from "./sqlite-type-map.ts"
