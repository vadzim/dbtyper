import { readFile } from "node:fs/promises"
import { join } from "node:path"
import * as z from "zod"

import { dialectOf, ImportError, type MigrationHistory } from "./import-types.ts"
import { exists, listFiles, placeholderNote, readSql } from "./read-common.ts"
import { folderMigrations } from "./read-prisma.ts"

const Journal = z.object({
	dialect: z.string().optional(),
	entries: z.array(z.object({ idx: z.number(), tag: z.string() })),
})
const Snapshot = z.object({ dialect: z.string().optional() })

async function parseJson<T>(path: string, schema: z.ZodType<T>): Promise<T> {
	const parsed = schema.safeParse(JSON.parse(await readFile(path, "utf-8").catch(() => "null")))
	if (!parsed.success) throw new ImportError(`${path}: not a drizzle-kit file (${parsed.error.message})`)
	return parsed.data
}

/**
 * The drizzle-kit `out` folder (IMP-5). v0: `meta/_journal.json` gives the order (`idx`) and the dialect, the SQL is
 * `<tag>.sql`, and a `.sql` file no entry names is not read, as drizzle-kit's runner does. v1 (no journal):
 * `<timestamp>_<name>/migration.sql` in folder-name order, the dialect from a `snapshot.json`.
 */
export async function readDrizzle(source: string): Promise<MigrationHistory> {
	const notes: string[] = []
	const journalPath = join(source, "meta", "_journal.json")
	let dialect: MigrationHistory["dialect"]
	const useDialect = (found: string | undefined, where: string) => {
		if (found === undefined) return
		const d = dialectOf(found, where)
		dialect = d.dialect
		if (d.note !== undefined) notes.push(d.note)
	}
	let migrations: MigrationHistory["migrations"]
	if (await exists(journalPath)) {
		const journal = await parseJson(journalPath, Journal)
		useDialect(journal.dialect, "meta/_journal.json")
		const entries = [...journal.entries].sort((a, b) => a.idx - b.idx)
		migrations = []
		for (const { tag } of entries) {
			const file = `${tag}.sql`
			if (!(await exists(join(source, file))))
				throw new ImportError(`${join(source, file)}: named by the journal, but missing`)
			migrations.push({ name: tag, file, sql: await readSql(join(source, file)) })
		}
		const named = new Set(entries.map(e => `${e.tag}.sql`))
		for (const file of (await listFiles(source)).filter(f => f.endsWith(".sql") && !named.has(f)).sort()) {
			notes.push(`${file}: not named by meta/_journal.json, not converted`)
		}
	} else {
		migrations = await folderMigrations(source)
		for (const m of migrations) {
			const snapshot = join(source, m.name, "snapshot.json")
			if (await exists(snapshot)) {
				useDialect((await parseJson(snapshot, Snapshot)).dialect, `${m.name}/snapshot.json`)
				break
			}
		}
	}
	for (const m of migrations) notes.push(...placeholderNote(m.name, m.sql))
	return { dialect, migrations, skipped: {}, notes }
}
