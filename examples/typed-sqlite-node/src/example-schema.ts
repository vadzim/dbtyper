import { sqlMigrations } from "dbtyper"
import type { SqliteSqlDriver } from "dbtyper/sqlite"

/** The migration modules, in order. The same modules feed the type chain below and the runtime runner in migrate.ts. */
export const migrationModules = [
	() => import("../migrations/001.do.users.ts"),
	() => import("../migrations/002.do.posts.ts"),
] as const

export async function exampleDb(driver: SqliteSqlDriver) {
	return sqlMigrations({ driver })
		.apply((await import("../migrations/001.do.users.ts")).generateSql())
		.apply((await import("../migrations/002.do.posts.ts")).generateSql())
		.database()
}
