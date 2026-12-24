/** The types every part of the migration import (IMP-1…IMP-9) shares. */

export type ImportDialect = "postgres" | "sqlite"

/** One migration of the source history, with exactly the SQL the source tool runs when migrating up (IMP-5, IMP-17). */
export type SourceMigration = {
	/** The source tool's name of the migration (folder, file or changeset name without the extension). */
	name: string
	/** Where it came from, for the module's header comment: a path relative to the source, plus a changeset if any. */
	file: string
	sql: string
}

export type MigrationHistory = {
	/** Undefined when the layout does not name a dialect: the caller must give one (IMP-5). */
	dialect: ImportDialect | undefined
	migrations: SourceMigration[]
	/** Down, undo and rollback migrations that were not read, by kind (IMP-11). */
	skipped: Record<string, number>
	/** Report lines about the history itself: repeatable migrations, placeholders, files the source does not name (IMP-5, IMP-12). */
	notes: string[]
	/** IMP-13: a schema dump: one step, always untyped, its effect only the dump's schema statements. */
	dump?: boolean
}

/** IMP-4: the one error the tool prints for a problem with the source, the format or the dialect. */
export class ImportError extends Error {
	override readonly name = "ImportError"
}

const DIALECT_NAMES: Record<string, ImportDialect> = {
	postgres: "postgres",
	postgresql: "postgres",
	cockroachdb: "postgres",
	sqlite: "sqlite",
	turso: "sqlite",
}

/** IMP-4, IMP-5: `cockroachdb` reads as postgres and `turso` as sqlite; any other engine is an error naming it. */
export function dialectOf(found: string, where: string): { dialect: ImportDialect; note?: string } {
	const dialect = DIALECT_NAMES[found.toLowerCase()]
	if (dialect === undefined) {
		throw new ImportError(`${where}: dialect "${found}" cannot be imported; dbtyper supports postgres and sqlite`)
	}
	const alias = found.toLowerCase()
	return alias === dialect || alias === "postgresql"
		? { dialect }
		: { dialect, note: `${where}: dialect ${alias} is read as ${dialect}` }
}
