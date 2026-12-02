/**
 * Prototype for spec issue #34 (migration import, IMP-5): readers of ordered SQL-migration directories. Each reader
 * returns the "up" SQL of every migration in the source tool's own order; nothing under the source is changed (IMP-3).
 * Held for the design PR; errors are plain `Error`s until the capability gets codes in the registry.
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs"
import { basename, join } from "node:path"

export type ImportDialect = "postgres" | "sqlite"
export type ImportFormat = "prisma" | "drizzle" | "golang-migrate" | "flyway"

export type SourceMigration = {
	/** The source tool's name of the migration (folder or file name without the extension). */
	name: string
	/** Path of the SQL file, relative to the source directory. */
	file: string
	sql: string
	/** Flyway `R__` file: the old tool reruns it when it changes (IMP-12). */
	repeatable?: true
}

export type MigrationHistory = {
	format: ImportFormat
	/** Undefined when the layout does not name a dialect (golang-migrate, Flyway): the caller must give one. */
	dialect: ImportDialect | undefined
	migrations: SourceMigration[]
	/** Down / undo files that were not read (IMP-11). */
	skippedDown: number
}

const DIALECT_NAMES: Record<string, ImportDialect> = {
	postgresql: "postgres",
	postgres: "postgres",
	cockroachdb: "postgres",
	sqlite: "sqlite",
	turso: "sqlite",
}

function dialectOf(found: string, where: string): ImportDialect {
	const dialect = DIALECT_NAMES[found.toLowerCase()]
	if (dialect === undefined) {
		throw new Error(`${where}: dialect "${found}" cannot be imported; dbtyper supports postgres and sqlite`)
	}
	return dialect
}

/** A UTF-8 file without its byte-order mark (a BOM is not SQL; the lexer would read it as a name). */
function readSql(path: string): string {
	const text = readFileSync(path, "utf-8")
	return text.startsWith("﻿") ? text.slice(1) : text
}

function subfoldersWithMigrationSql(source: string): SourceMigration[] {
	return readdirSync(source)
		.filter(name => statSync(join(source, name)).isDirectory() && existsSync(join(source, name, "migration.sql")))
		.sort()
		.map(name => ({ name, file: join(name, "migration.sql"), sql: readSql(join(source, name, "migration.sql")) }))
}

/** `prisma/migrations/<timestamp>_<name>/migration.sql` in folder-name order; the dialect from `migration_lock.toml`. */
function readPrisma(source: string): MigrationHistory {
	const lock = join(source, "migration_lock.toml")
	let dialect: ImportDialect | undefined
	if (existsSync(lock)) {
		const provider = /^\s*provider\s*=\s*"([^"]+)"/m.exec(readFileSync(lock, "utf-8"))
		if (provider !== null) dialect = dialectOf(provider[1]!, "migration_lock.toml")
	}
	return { format: "prisma", dialect, migrations: subfoldersWithMigrationSql(source), skippedDown: 0 }
}

type DrizzleJournal = { dialect?: string; entries?: { idx: number; tag: string }[] }

/**
 * drizzle-kit `out` folder. v0: `meta/_journal.json` gives the order (`idx`) and the dialect, the SQL is `<tag>.sql`.
 * v1 (no journal): `<timestamp>_<name>/migration.sql` in folder-name order, the dialect from a `snapshot.json`.
 */
function readDrizzle(source: string): MigrationHistory {
	const journalPath = join(source, "meta", "_journal.json")
	if (existsSync(journalPath)) {
		const journal = JSON.parse(readFileSync(journalPath, "utf-8")) as DrizzleJournal
		const entries = [...(journal.entries ?? [])].sort((a, b) => a.idx - b.idx)
		return {
			format: "drizzle",
			dialect: journal.dialect === undefined ? undefined : dialectOf(journal.dialect, "meta/_journal.json"),
			migrations: entries.map(e => ({
				name: e.tag,
				file: `${e.tag}.sql`,
				sql: readSql(join(source, `${e.tag}.sql`)),
			})),
			skippedDown: 0,
		}
	}
	const migrations = subfoldersWithMigrationSql(source)
	let dialect: ImportDialect | undefined
	for (const m of migrations) {
		const snapshot = join(source, m.name, "snapshot.json")
		if (existsSync(snapshot)) {
			const found = (JSON.parse(readFileSync(snapshot, "utf-8")) as { dialect?: string }).dialect
			if (found !== undefined) dialect = dialectOf(found, `${m.name}/snapshot.json`)
			break
		}
	}
	return { format: "drizzle", dialect, migrations, skippedDown: 0 }
}

/** Compares dot- or underscore-separated version numbers part by part (`1.10` after `1.9`, `2` equal to `2.0`). */
function compareVersions(a: string, b: string): number {
	const pa = a.split(/[._]/).map(Number)
	const pb = b.split(/[._]/).map(Number)
	for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
		const d = (pa[i] ?? 0) - (pb[i] ?? 0)
		if (d !== 0) return d
	}
	return 0
}

function failOnSameVersion(versioned: { version: string; name: string }[], source: string): void {
	for (let i = 1; i < versioned.length; i++) {
		if (compareVersions(versioned[i - 1]!.version, versioned[i]!.version) === 0) {
			throw new Error(
				`${basename(source)}: two migrations have version ${versioned[i]!.version}: ` +
					`${versioned[i - 1]!.name} and ${versioned[i]!.name}`,
			)
		}
	}
}

/** golang-migrate: `<version>_<title>.up.sql` in numeric version order; `.down.sql` files are counted, not read. */
function readGolangMigrate(source: string): MigrationHistory {
	const files = readdirSync(source)
	const ups = files
		.map(file => ({ file, match: /^(\d+)_(.*)\.up\.sql$/.exec(file) }))
		.filter(f => f.match !== null)
		.map(f => ({ file: f.file, version: f.match![1]!, name: f.file.replace(/\.up\.sql$/, "") }))
		.sort((a, b) => compareVersions(a.version, b.version) || (a.name < b.name ? -1 : 1))
	failOnSameVersion(ups, source)
	return {
		format: "golang-migrate",
		dialect: undefined,
		migrations: ups.map(u => ({ name: u.name, file: u.file, sql: readSql(join(source, u.file)) })),
		skippedDown: files.filter(f => /\.down\.sql$/.test(f)).length,
	}
}

/**
 * Flyway: `V<version>__<description>.sql` in version order, then `R__<description>.sql` repeatables in description
 * order; `U` undo files are counted, not read. Files in subfolders are found too (Flyway scans locations recursively).
 */
function readFlyway(source: string): MigrationHistory {
	const files = (readdirSync(source, { recursive: true }) as string[]).filter(f => f.endsWith(".sql")).sort()
	const versioned: { file: string; version: string; name: string }[] = []
	const repeatable: SourceMigration[] = []
	let skippedDown = 0
	for (const file of files) {
		const name = basename(file, ".sql")
		const v = /^V(\d+(?:[._]\d+)*)__/.exec(name)
		if (v !== null) versioned.push({ file, version: v[1]!, name })
		else if (/^R__/.test(name)) repeatable.push({ name, file, sql: readSql(join(source, file)), repeatable: true })
		else if (/^U\d/.test(name)) skippedDown++
	}
	versioned.sort((a, b) => compareVersions(a.version, b.version))
	failOnSameVersion(versioned, source)
	repeatable.sort((a, b) => (a.name < b.name ? -1 : 1))
	return {
		format: "flyway",
		dialect: undefined,
		migrations: [
			...versioned.map(v => ({ name: v.name, file: v.file, sql: readSql(join(source, v.file)) })),
			...repeatable,
		],
		skippedDown,
	}
}

const READERS: Record<ImportFormat, (source: string) => MigrationHistory> = {
	prisma: readPrisma,
	drizzle: readDrizzle,
	"golang-migrate": readGolangMigrate,
	flyway: readFlyway,
}

export const IMPORT_FORMATS = Object.keys(READERS) as ImportFormat[]

/** Reads the migration history at `source` (a directory) in the given tool's layout. */
export function readMigrationHistory(format: ImportFormat, source: string): MigrationHistory {
	const reader = READERS[format]
	if (reader === undefined) {
		throw new Error(`unknown import format "${format}"; known: ${IMPORT_FORMATS.join(", ")}`)
	}
	if (!existsSync(source) || !statSync(source).isDirectory()) {
		throw new Error(`${source}: not a directory`)
	}
	const history = reader(source)
	if (history.migrations.length === 0) {
		throw new Error(`${source}: no ${format} migrations found`)
	}
	return history
}
