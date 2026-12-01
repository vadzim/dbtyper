import { sqlMigrations, type SqlDriver } from "dbtyper"
import type { PostgresDriver } from "dbtyper/postgres"

export async function exampleDb(driver: SqlDriver<PostgresDriver>) {
	return (
		sqlMigrations({ driver })
			.apply((await import("../migrations/001.do.schemas.js")).generateSql())
			.apply((await import("../migrations/002.do.users.js")).generateSql())
			.apply((await import("../migrations/003.do.agenda.js")).generateSql())
			.apply((await import("../migrations/004.do.seed_users.js")).generateSql())
			// RUN-44: an untyped migration module; postgrator runs its SQL, the chain reads its effect (SCHEMA-33)
			.applyUntyped((await import("../migrations/005.do.events.js")).generateSql(), {
				effect: (await import("../migrations/005.do.events.js")).effect(),
				name: "005",
			})
			.database()
	)
}
