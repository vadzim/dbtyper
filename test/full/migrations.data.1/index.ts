import type { PostgresDriver } from "../../../src/postgres/index.ts"
import { createDriver, sqlMigrations } from "../../../src/core/sql-database.ts"

export const createTestDatabase = async () =>
	sqlMigrations({
		driver: createDriver<PostgresDriver>({ query: async () => [] }),
	})
		.apply((await import("./001.do.schemas.ts")).generateSql())
		.apply((await import("./002.do.users.ts")).generateSql())
		.apply((await import("./003.do.agenda.ts")).generateSql())
		.apply((await import("./004.do.seed_users.ts")).generateSql())
		.database()
