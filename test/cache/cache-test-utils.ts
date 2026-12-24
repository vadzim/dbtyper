// Shared helpers of the Check tests of the type-level schema cache (#457: CACHE-1…6, LIM-20, LIM-21, ERR-32, TEST-22).
// They touch only the public surface: the `dbtyper cache` command, node_modules/dbtyper/cache/index.d.ts, `tsc` and the
// language server. The fixture is TEST-22's generated editor fixture, written into a scratch project that depends on the
// packed `dbtyper` (so `node_modules/dbtyper/cache/index.d.ts` exists) with its imports pointing at `dbtyper`.
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { performance } from "node:perf_hooks"
import { pathToFileURL } from "node:url"

import { calibrate, scaleFor } from "../../scripts/bench-editor-budget.ts"
import { lspSession } from "../../scripts/bench-editor-clients.ts"
import { REPORT_HOVER_WORD, writeEditorFixture } from "../bench/editor-fixture.ts"
import { fixtureDialects, fixtureMigrations } from "../bench/editor-fixture-model.ts"
import { crudQueries } from "../bench/editor-fixture-queries.ts"
import { repoRoot, scratchProject, sh } from "../import/import-test-utils.ts"

export { repoRoot, sh }
export type DialectName = "postgres" | "sqlite"
export const dialects: DialectName[] = ["postgres", "sqlite"]
export const MIGRATIONS = 200

export type CacheProject = {
	dir: string
	dialect: DialectName
	/** The 200 SQL texts, in order (what CACHE-3 keys the cache by). */
	sql: string[]
	/** `node_modules/dbtyper/cache/index.d.ts` as the package ships it (empty), for `useCache(…, "none")`. */
	shipped: string
	dispose: () => Promise<void>
}

export const cacheFile = (dir: string) => join(dir, "node_modules/dbtyper/cache/index.d.ts")
export const migrationFile = (dir: string, n: number) => join(dir, `src/migrations/m${String(n).padStart(3, "0")}.ts`)

const tsExe = async (): Promise<string> =>
	(
		(await import(pathToFileURL(join(repoRoot, "node_modules/@typescript/native/lib/getExePath.js")).href)) as {
			default: () => string
		}
	).default()

/** A scratch project (git repo, node_modules ignored) holding the editor fixture of `dialect` under `src/`, importing `dbtyper`. */
export async function fixtureProject(
	dialect: DialectName,
	options: { include?: string[] | null; errorFile?: boolean } = {},
): Promise<CacheProject> {
	const project = await scratchProject()
	const tmp = await mkdtemp(join(tmpdir(), "dbtyper-cache-fixture-"))
	await writeEditorFixture(tmp, repoRoot)
	await cp(join(tmp, dialect), join(project.dir, "src"), { recursive: true })
	await rm(tmp, { recursive: true, force: true })
	await rm(join(project.dir, "src/tsconfig.json"))
	for (const name of ["schema.ts", "report.ts", "crud.ts"]) await retarget(join(project.dir, "src", name))
	for (let n = 1; n <= MIGRATIONS; n++) await retarget(migrationFile(project.dir, n))
	await setTsconfig(project.dir, options.include)
	if (options.errorFile === true)
		await writeFile(
			join(project.dir, "src/errors.error.test-d.ts"),
			`import { db } from "./schema.ts"\n\nexport const bad = () => db.query(\`select no_such_column from users\`)\n`,
		)
	const d = fixtureDialects.find(x => x.name === dialect)!
	return {
		...project,
		dialect,
		sql: fixtureMigrations(d),
		shipped: await readFile(cacheFile(project.dir), "utf8"),
	}
}

/** The fixture imports the repository's `src/…`: point it at the installed package instead. */
async function retarget(file: string): Promise<void> {
	const text = await readFile(file, "utf8")
	await writeFile(
		file,
		text
			.replace(/"[^"]*\/src\/(postgres|sqlite)\/index\.ts"/g, '"dbtyper/$1"')
			.replace(/"[^"]*\/src\/index\.ts"/g, '"dbtyper"'),
	)
}

/** CACHE-1: the user's tsconfig.json is the project's own; `include` null = none, else the list. */
export async function setTsconfig(dir: string, include: string[] | null | undefined): Promise<void> {
	const base = JSON.parse(await readFile(join(dir, "tsconfig.json"), "utf8")) as { compilerOptions: object }
	await writeFile(
		join(dir, "tsconfig.json"),
		JSON.stringify({ compilerOptions: base.compilerOptions, ...(include == null ? {} : { include }) }),
	)
}

/** `dbtyper cache` in `dir`. */
export const runCache = (dir: string) => sh(dir, "npx dbtyper cache")
export const tsc = (dir: string) => sh(dir, "npx tsc --noEmit -p .")

/** The cache file as it is after `dbtyper cache` (run once), or the shipped empty one. */
export async function useCache(p: CacheProject, which: "none" | "current"): Promise<void> {
	if (which === "none") return void (await writeFile(cacheFile(p.dir), p.shipped))
	const r = await runCache(p.dir)
	if (r.code !== 0) throw new Error(`dbtyper cache failed: ${r.stdout}${r.stderr}`)
}

/** Replaces the SQL of migration `n` (the module keeps the shape the fixture writes). */
export const setMigrationSql = (dir: string, n: number, sql: string) =>
	writeFile(
		migrationFile(dir, n),
		`import { migration } from "dbtyper"\n\nexport const sql = migration(\`\n\t${sql.replaceAll("`", "\\`")}\n\`)\n`,
	)

/** Number of the fixture's migration steps that `schema.ts` applies (a chain of fewer: LIM-21). */
export async function truncateChain(dir: string, keep: number): Promise<() => Promise<void>> {
	const file = join(dir, "src/schema.ts")
	const full = await readFile(file, "utf8")
	const drop = new Set(
		Array.from({ length: MIGRATIONS - keep }, (_, i) => `m${String(keep + i + 1).padStart(3, "0")}`),
	)
	const shorter = full
		.split("\n")
		.filter(line => ![...drop].some(name => line.includes(`.apply(${name})`) || line.includes(`sql as ${name} `)))
		.join("\n")
	await writeFile(file, shorter)
	return () => writeFile(file, full)
}

/** The line (1-based) of `schema.ts` that applies migration `n`. */
export async function applyLine(dir: string, n: number): Promise<number> {
	const lines = (await readFile(join(dir, "src/schema.ts"), "utf8")).split("\n")
	return lines.findIndex(l => l.includes(`.apply(m${String(n).padStart(3, "0")})`)) + 1
}

/** Every query's hover text: the report query, the 20 CRUD queries and, when given, extra `[file, word]` pairs. */
export async function hoverTypes(dir: string, extra: [string, string][] = []): Promise<string[]> {
	const exe = await tsExe()
	const targets: [string, string][] = [
		["report.ts", REPORT_HOVER_WORD],
		...crudQueries(fixtureDialects[0]!).map((_, i): [string, string] => ["crud.ts", `q${i + 1}`]),
		...extra,
	]
	const out: string[] = []
	for (const file of new Set(targets.map(t => t[0]))) {
		const path = join(dir, "src", file)
		const text = await readFile(path, "utf8")
		const session = await lspSession(exe, path, dir)
		try {
			await session.start()
			await session.open()
			for (const [, word] of targets.filter(t => t[0] === file)) {
				const offset = text.indexOf(`const ${word}`) + "const ".length + 1
				const before = text.slice(0, offset).split("\n")
				out.push(await session.hover({ line: before.length - 1, character: (before.at(-1) ?? "").length }))
			}
		} finally {
			await session.close()
		}
	}
	return out
}

const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] ?? NaN

/** LIM-20: median over `runs` of the time to the report query's hover type after one typed character, and the peak RSS (MB). */
export async function hoverAfterEdit(dir: string, runs = 5): Promise<{ ms: number; peakRssMb: number }> {
	const file = join(dir, "src/report.ts")
	const text = await readFile(file, "utf8")
	const word = text.indexOf(`const ${REPORT_HOVER_WORD}`) + "const ".length + 1
	const edit = text.indexOf("limit 50") + "limit 5".length
	const at = (offset: number) => {
		const before = text.slice(0, offset).split("\n")
		return { line: before.length - 1, character: (before.at(-1) ?? "").length }
	}
	const times: number[] = []
	const memory: number[] = []
	for (let run = 0; run < runs; run++) {
		const session = await lspSession(await tsExe(), file, dir)
		try {
			await session.start()
			await session.open()
			await session.hover(at(word))
			const t = performance.now()
			await session.edit(at(edit), "0", false)
			const answer = await session.hover(at(word))
			times.push(performance.now() - t)
			if (!/revenue/.test(answer)) throw new Error(`no row type in the hover: ${answer.slice(0, 300)}`)
			const peak = await session.peakMemoryMb()
			if (peak !== undefined) memory.push(peak)
		} finally {
			await session.close()
		}
	}
	return { ms: median(times), peakRssMb: median(memory) }
}

/** The hover path's instantiations: `tsgo --extendedDiagnostics --singleThreaded` over `src/<file>` and what it imports (LIM-20, LIM-21). */
export async function instantiations(dir: string, file: "report.ts" | "schema.ts"): Promise<number> {
	await writeFile(
		join(dir, "tsconfig.cost.json"),
		JSON.stringify({ extends: "./tsconfig.json", include: [], files: [`src/${file}`] }),
	)
	const r = await sh(dir, `${await tsExe()} -p tsconfig.cost.json --noEmit --extendedDiagnostics --singleThreaded`)
	const n = Number(/^Instantiations:\s+(\d+)/m.exec(r.stdout)?.[1])
	if (r.code !== 0 || !Number.isFinite(n)) throw new Error(`cost run failed: ${r.stdout}${r.stderr}`)
	return n
}

/** LIM-20's time scale: the reference program's ratio to the reference machine (at least 1). */
export async function timeScale(): Promise<number> {
	const dir = await mkdtemp(join(tmpdir(), "dbtyper-cache-calibrate-"))
	try {
		return scaleFor(await calibrate(await tsExe(), dir))
	} finally {
		await rm(dir, { recursive: true, force: true })
	}
}

/** Whitespace-insensitive form of an SQL text, to find it as a key of the cache file whatever quoting the file uses. */
export const flat = (text: string) =>
	text
		.replace(/\\[nt]/g, " ")
		.replace(/\s+/g, " ")
		.trim()
