import { join } from "node:path"

import { ImportError, type MigrationHistory } from "./import-types.ts"
import { byName, compareVersions, failOnSameVersion, listFiles, placeholderNote, readSql } from "./read-common.ts"

/** The part a migration tool marks as "up": dbmate between `-- migrate:up` and `-- migrate:down`, goose between `-- +goose Up` and `-- +goose Down` (IMP-5). */
const UP_MARKERS = [
	{ up: /^--\s*migrate:up\b.*$/im, down: /^--\s*migrate:down\b.*$/im },
	{ up: /^--\s*\+goose\s+Up\b.*$/im, down: /^--\s*\+goose\s+Down\b.*$/im },
]

function upPart(sql: string): { sql: string; hadDown: boolean } {
	for (const { up, down } of UP_MARKERS) {
		const start = up.exec(sql)
		if (start === null) continue
		const rest = sql.slice(start.index + start[0].length).replace(/^\r?\n/, "")
		const end = down.exec(rest)
		return { sql: rest.slice(0, end?.index), hadDown: end !== null }
	}
	return { sql, hadDown: false }
}

/**
 * A directory of numbered `.sql` files (IMP-5, IMP-Q11): golang-migrate's `N_name.up.sql` (`.down.sql` not read), dbmate,
 * goose and Atlas files, ordered by the leading number (numeric, then by name; unnumbered files last).
 */
export async function readSqlFiles(source: string): Promise<MigrationHistory> {
	const all = (await listFiles(source)).filter(f => f.endsWith(".sql")).sort(byName)
	const skipped: Record<string, number> = {}
	const count = (kind: string) => (skipped[kind] = (skipped[kind] ?? 0) + 1)
	const ups = all
		.filter(f => !f.endsWith(".down.sql") || (count("golang-migrate .down.sql"), false))
		.map(file => ({ file, version: /^\d+/.exec(file)?.[0], name: file.replace(/(\.up)?\.sql$/, "") }))
		.sort(
			(a, b) =>
				(a.version === undefined || b.version === undefined
					? Number(a.version === undefined) - Number(b.version === undefined)
					: compareVersions(a.version, b.version)) || byName(a.name, b.name),
		)
	failOnSameVersion(ups.filter((u): u is typeof u & { version: string } => u.version !== undefined))
	const migrations: MigrationHistory["migrations"] = []
	const notes: string[] = []
	for (const { file, name } of ups) {
		const part = upPart(await readSql(join(source, file)))
		if (part.hadDown) count("dbmate/goose down part")
		migrations.push({ name, file, sql: part.sql })
		notes.push(...placeholderNote(name, part.sql))
	}
	if (migrations.length === 0) throw new ImportError(`${source}: no .sql files found`)
	return { dialect: undefined, migrations, skipped, notes }
}
