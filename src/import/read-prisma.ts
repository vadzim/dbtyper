import { join } from "node:path"
import { readdir } from "node:fs/promises"

import { dialectOf, ImportError, type MigrationHistory } from "./import-types.ts"
import { byName, exists, isDirectory, placeholderNote, readSql } from "./read-common.ts"
import { readFile } from "node:fs/promises"

/** The folders of `source` that hold a `migration.sql`, in folder-name order (Prisma, Drizzle v1). */
export async function folderMigrations(source: string): Promise<MigrationHistory["migrations"]> {
	const names = (await readdir(source)).sort(byName)
	const migrations: MigrationHistory["migrations"] = []
	for (const name of names) {
		const file = join(name, "migration.sql")
		if ((await isDirectory(join(source, name))) && (await exists(join(source, file)))) {
			migrations.push({ name, file, sql: await readSql(join(source, file)) })
		}
	}
	return migrations
}

/** `prisma/migrations/<timestamp>_<name>/migration.sql` in folder-name order; the dialect from `migration_lock.toml` (IMP-5). */
export async function readPrisma(source: string): Promise<MigrationHistory> {
	const notes: string[] = []
	let dialect: MigrationHistory["dialect"]
	const lock = join(source, "migration_lock.toml")
	if (await exists(lock)) {
		const provider = /^\s*provider\s*=\s*"([^"]+)"/m.exec(await readFile(lock, "utf-8"))
		if (provider === null) throw new ImportError(`${lock}: no provider`)
		const found = dialectOf(provider[1]!, "migration_lock.toml")
		dialect = found.dialect
		if (found.note !== undefined) notes.push(found.note)
	}
	const migrations = await folderMigrations(source)
	for (const m of migrations) notes.push(...placeholderNote(m.name, m.sql))
	return { dialect, migrations, skipped: {}, notes }
}
