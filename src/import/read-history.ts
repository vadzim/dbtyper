import { ImportError, type MigrationHistory } from "./import-types.ts"
import { exists, isDirectory } from "./read-common.ts"
import { readDrizzle } from "./read-drizzle.ts"
import { readFlyway } from "./read-flyway.ts"
import { readLiquibase } from "./read-liquibase.ts"
import { readPrisma } from "./read-prisma.ts"
import { readSqlFiles } from "./read-sql.ts"

/** IMP-5: one row per format; a new format is a new row (the formats `dump` and `typeorm` of IMP-13, IMP-19 come as rows). */
const READERS: Record<string, (source: string) => Promise<MigrationHistory>> = {
	prisma: readPrisma,
	drizzle: readDrizzle,
	flyway: readFlyway,
	"liquibase-sql": readLiquibase,
	sql: readSqlFiles,
}

/** Reads the history at `source` in the given format; IMP-4 errors for an unknown format or an unreadable source. */
export async function readHistory(format: string, source: string): Promise<MigrationHistory> {
	const reader = Object.hasOwn(READERS, format) ? READERS[format] : undefined
	if (reader === undefined) {
		throw new ImportError(
			`unknown or not yet available import format "${format}"; known: ${Object.keys(READERS).join(", ")}`,
		)
	}
	const readable = (await isDirectory(source)) || (format === "liquibase-sql" && (await exists(source)))
	if (!readable) {
		throw new ImportError(`${source}: not a directory`)
	}
	const history = await reader(source)
	if (history.migrations.length === 0) throw new ImportError(`${source}: no ${format} migrations found`)
	return history
}
