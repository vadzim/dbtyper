import { sqlMigrations } from "dbtyper"
import type { SqliteSqlDriver } from "dbtyper/sqlite"

/** The migration modules, in order. The same modules feed the type chain below and the runtime runner in migrate.ts. */
export const migrationModules = [
	() => import("../migrations/001.do.users.ts"),
	() => import("../migrations/002.do.posts.ts"),
	() => import("../migrations/003.do.post_search.js"),
] as const

export async function exampleDb(driver: SqliteSqlDriver) {
	const postSearch = await import("../migrations/003.do.post_search.js")
	return (
		sqlMigrations({ driver })
			.apply((await import("../migrations/001.do.users.ts")).generateSql())
			.apply((await import("../migrations/002.do.posts.ts")).generateSql())
			// RUN-44: an untyped migration module; the runner runs its SQL, the chain reads its effect (SCHEMA-33)
			.applyUntyped(postSearch.generateSql(), { effect: postSearch.effect(), name: "003" })
			.database()
	)
}
