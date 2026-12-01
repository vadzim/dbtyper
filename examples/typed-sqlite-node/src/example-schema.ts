import { sqlMigrations, type SqlDriver } from "dbtyper"
import type { SqliteDriver } from "dbtyper/sqlite"

/** The migration modules, in order. The same modules feed the type chain below and the runtime runner in migrate.ts. */
export const migrationModules = [
	() => import("../migrations/001.do.users.js"),
	() => import("../migrations/002.do.posts.js"),
	() => import("../migrations/003.do.post_search.js"),
] as const

export async function exampleDb(driver: SqlDriver<SqliteDriver>) {
	const postSearch = await import("../migrations/003.do.post_search.js")
	return (
		sqlMigrations({ driver })
			.apply((await import("../migrations/001.do.users.js")).generateSql())
			.apply((await import("../migrations/002.do.posts.js")).generateSql())
			// RUN-44: an untyped migration module; the runner runs its SQL, the chain reads its effect (SCHEMA-33)
			.applyUntyped(postSearch.generateSql(), { effect: postSearch.effect(), name: "003" })
			.database()
	)
}
