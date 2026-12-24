/** IMP-1: `importMigrations`, the library function behind `npx dbtyper import`. */
import { mkdir, readFile, rm, writeFile } from "node:fs/promises"
import { join, resolve } from "node:path"

import { dialectOf, ImportError, type ImportDialect } from "./import-types.ts"
import { readHistory } from "./read-history.ts"
import { exists } from "./read-common.ts"
import { buildReport, type ImportReport } from "./report.ts"
import { planHistory, probeStatements } from "./probe.ts"
import { DEFAULT_OPTIONS, OPTIONS_FILE } from "./render.ts"
import { editedModules, syncOutput } from "./rerun.ts"
import { verifyChain } from "./verify.ts"

export type ImportOptions = {
	/** The history's format (IMP-5, IMP-13, IMP-19). */
	format: "prisma" | "drizzle" | "flyway" | "liquibase-sql" | "sql" | "dump" | "typeorm"
	/** The directory of the history, or the file of a `dump` or of one Liquibase changelog (IMP-1). */
	source: string
	/** Default `db/dbtyper` (IMP-1). */
	out?: string
	/** `postgres` or `sqlite`; needed by the formats whose layout names none (IMP-5). */
	dialect?: "postgres" | "sqlite"
	/** IMP-10: write nothing; throw naming each file that would change, or the type errors of the chain. */
	check?: boolean
}

/**
 * IMP-1…IMP-9: reads the history, asks `tsc` which statements dbtyper types, writes one module per migration and the chain
 * file to `out` and returns the report. Nothing is written when an error is thrown (IMP-4); nothing under `source` is
 * ever changed and nothing outside `out` written (IMP-3); no database is touched (IMP-2).
 */
export async function importMigrations(options: ImportOptions): Promise<ImportReport> {
	const out = resolve(options.out ?? "db/dbtyper")
	const history = await readHistory(options.format, options.source)
	const given = options.dialect === undefined ? undefined : dialectOf(options.dialect, "--dialect")
	const dialect: ImportDialect | undefined = given?.dialect ?? history.dialect
	if (dialect === undefined) {
		throw new ImportError(
			`a ${options.format} history does not name its dialect: pass --dialect postgres or --dialect sqlite`,
		)
	}
	if (given?.note !== undefined) history.notes.push(given.note)

	const planned = planHistory(history, dialect)

	const check = options.check === true
	const outExisted = await exists(out)
	let succeeded = false
	const probeDir = join(out, ".dbtyper-import-probe")
	await mkdir(probeDir, { recursive: true })
	try {
		await probeStatements(probeDir, dialect, planned)
		// IMP-Q8: an `options.ts` the user already has is checked with the chain and never rewritten.
		const optionsPath = join(out, OPTIONS_FILE)
		const kept = (await exists(optionsPath)) ? await readFile(optionsPath, "utf-8") : undefined
		const edited = await editedModules(out)
		const { files, texts } = await verifyChain(probeDir, dialect, planned, kept ?? DEFAULT_OPTIONS, edited)
		const sources = new Map(files.map((file, i) => [file, planned[i]!.source.sql]))
		await syncOutput(out, texts, edited, sources, check)
		if (kept === undefined && !check) await writeFile(optionsPath, DEFAULT_OPTIONS)
		succeeded = !check
		return buildReport(
			history,
			planned,
			files,
			[...edited.keys()].filter(name => texts.has(name)),
		)
	} finally {
		await rm(probeDir, { recursive: true, force: true })
		// Nothing is left when the import fails or only checks (IMP-4, IMP-10).
		if (!outExisted && !succeeded) await rm(out, { recursive: true, force: true }).catch(() => undefined)
	}
}
