import { basename, join } from "node:path"

import type { MigrationHistory } from "./import-types.ts"
import { byName, compareVersions, failOnSameVersion, listFiles, placeholderNote, readSql } from "./read-common.ts"

/**
 * Flyway (IMP-5): `V<version>__<description>.sql` in version order, also in subfolders, then the `R__` repeatable
 * migrations in description order; `U` undo files are counted, not read (IMP-11).
 */
export async function readFlyway(source: string): Promise<MigrationHistory> {
	const files = (await listFiles(source, true)).filter(f => f.endsWith(".sql")).sort(byName)
	const versioned: { file: string; version: string; name: string }[] = []
	const repeatable: { file: string; name: string }[] = []
	let undo = 0
	for (const file of files) {
		const name = basename(file, ".sql")
		const v = /^V(\d+(?:[._]\d+)*)__/.exec(name)
		if (v !== null) versioned.push({ file, version: v[1]!, name })
		else if (name.startsWith("R__")) repeatable.push({ file, name })
		else if (/^U\d/.test(name)) undo++
	}
	versioned.sort((a, b) => compareVersions(a.version, b.version))
	failOnSameVersion(versioned)
	repeatable.sort((a, b) => byName(a.name, b.name))
	const migrations = []
	const notes: string[] = []
	for (const { file, name } of [...versioned, ...repeatable]) {
		const sql = await readSql(join(source, file))
		migrations.push({ name, file, sql })
		if (name.startsWith("R__")) {
			notes.push(`${name}: repeatable: the old tool reruns it when it changes; dbtyper types it once at the end`)
		}
		notes.push(...placeholderNote(name, sql))
	}
	return { dialect: undefined, migrations, skipped: undo > 0 ? { "undo migrations (Flyway U)": undo } : {}, notes }
}
