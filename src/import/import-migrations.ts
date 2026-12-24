/** IMP-1: `importMigrations`, the library function behind `npx dbtyper import`. */
import { mkdir, rm, writeFile } from "node:fs/promises"
import { join, resolve } from "node:path"

import { dialectOf, ImportError, type ImportDialect } from "./import-types.ts"
import { splitStatements } from "./import-split.ts"
import { readHistory } from "./read-history.ts"
import { exists } from "./read-common.ts"
import { buildReport, type ImportReport } from "./report.ts"
import { moduleName, renderChain, renderModule, renderProbe, type PlannedMigration } from "./render.ts"
import { typecheckDir, type Diagnostic } from "./typecheck.ts"

export type ImportOptions = {
	/** The history's format (IMP-5); `dump` and `typeorm` are named by the spec and come with #449. */
	format: "prisma" | "drizzle" | "flyway" | "liquibase-sql" | "sql" | "dump" | "typeorm"
	/** The directory of the history (IMP-1). */
	source: string
	/** Default `db/dbtyper` (IMP-1). */
	out?: string
	/** `postgres` or `sqlite`; needed by the formats whose layout names none (IMP-5). */
	dialect?: "postgres" | "sqlite"
	/** IMP-10: only for the re-run, #449. */
	check?: boolean
}

const DATA_STATEMENT = /^(?:insert|update|delete|select|with|values|replace)\b/i

/** The step lines of the generated `index.ts` (`\tconst s<N> = …`), by 0-based migration index. */
function stepLines(chain: string): Map<number, number> {
	const lines = new Map<number, number>()
	chain.split("\n").forEach((text, i) => {
		const n = /^\tconst s(\d+) = /.exec(text)?.[1]
		if (n !== undefined) lines.set(i + 1, Number(n) - 1)
	})
	return lines
}

function describe(diagnostics: Diagnostic[]): string {
	return diagnostics
		.slice(0, 5)
		.map(d => `${d.file}:${d.line}: ${d.text}`)
		.join("\n")
}

/**
 * IMP-1…IMP-9: reads the history, asks `tsc` which statements dbtyper types, writes one module per migration and the chain
 * file to `out` and returns the report. Nothing is written when an error is thrown (IMP-4); nothing under `source` is
 * ever changed and nothing outside `out` written (IMP-3); no database is touched (IMP-2).
 */
export async function importMigrations(options: ImportOptions): Promise<ImportReport> {
	if (options.check === true) throw new ImportError("--check is not available yet (IMP-10, #449)")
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

	const planned: PlannedMigration[] = history.migrations.map(source => ({
		source,
		untyped: false,
		statements: splitStatements(source.sql, dialect).map(text => ({
			text,
			data: DATA_STATEMENT.test(text),
			error: undefined,
		})),
	}))

	const outExisted = await exists(out)
	let succeeded = false
	const probeDir = join(out, ".dbtyper-import-probe")
	await mkdir(probeDir, { recursive: true })
	try {
		// Which statements does dbtyper type? One `.apply` per statement; a statement it rejects leaves the schema as it was.
		const probe = renderProbe(dialect, planned)
		await writeFile(join(probeDir, "probe.ts"), probe.text)
		const found = await typecheckDir(probeDir)
		await rm(join(probeDir, "probe.ts"))
		const stray = found.filter(d => !probe.steps.has(d.line))
		if (stray.length > 0) throw new ImportError(`cannot type-check the history:\n${describe(stray)}`)
		for (const d of found) {
			const at = probe.steps.get(d.line)!
			const statement = planned[at.migration]!.statements[at.statement]!
			if (statement.error === undefined && !statement.data) statement.error = d.text
			planned[at.migration]!.untyped = true
		}
		// A data statement left out of an untyped step is listed too; a typed step keeps them in its `.apply` (IMP-14).

		const files = planned.map((m, i) => moduleName(i, m.source.name))
		const modules = (): Map<string, string> =>
			new Map([
				...planned.map((m, i) => [files[i]!, renderModule(m)] as const),
				["index.ts", renderChain(dialect, planned, files)],
			])

		// IMP-9: the chain as written type-checks. A migration that types statement by statement but not as a whole
		// becomes an untyped step too; that is a one-pass repair, not a loop.
		for (let round = 0; ; round++) {
			const rendered = modules()
			for (const [name, text] of rendered) await writeFile(join(probeDir, name), text)
			const errors = await typecheckDir(probeDir)
			if (errors.length === 0) break
			const lines = stepLines(rendered.get("index.ts")!)
			const bad = errors.filter(
				d => d.file !== "index.ts" || !lines.has(d.line) || planned[lines.get(d.line)!]!.untyped,
			)
			if (round > 0 || bad.length > 0)
				throw new ImportError(
					`the imported chain does not type-check:\n${describe(bad.length > 0 ? bad : errors)}`,
				)
			for (const d of errors) planned[lines.get(d.line)!]!.untyped = true
		}

		await mkdir(out, { recursive: true })
		for (const [name, text] of modules()) await writeFile(join(out, name), text)
		succeeded = true
		return buildReport(history, planned, files)
	} finally {
		await rm(probeDir, { recursive: true, force: true })
		if (!outExisted && !succeeded) await rm(out, { recursive: true, force: true }).catch(() => undefined)
	}
}
