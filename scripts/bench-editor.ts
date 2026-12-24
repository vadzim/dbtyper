// npm run bench:editor (#219, P-12): editor speed on a realistic project, not part of test:ci.
// 1. Writes the fixture of test/bench/editor-fixture.ts (40 tables, 200 migrations, a 30-line report query and 20
//    CRUD queries, PostgreSQL and SQLite) to .logs/bench-editor.
// 2. `tsc --noEmit --extendedDiagnostics` on each fixture, TypeScript 7 (the project's tsc).
// 3. Hover and completion (after `rows[0]?.`) on the report query through TypeScript 7's language server: cold (a fresh server per run: open the file, first request),
//    warm (the same request again) and after an edit (one character typed into the SQL, then the request).
//    Each number is the median of RUNS runs (default 5; `--runs N`), in milliseconds.
//    SQL completion (#279): Ctrl+Space inside the report query's SQL string (after "limit 5"), the same three timings.
// 4. The same for each fixture with the schema cache of `dbtyper cache` (`<dialect>, full cache`, #457; the plain
//    fixture is `<dialect>, no cache`), and the hover path's instantiations with no cache, a full cache and a cache
//    that misses the last 5 migrations (LIM-20, LIM-21).
// 5. The same for each fixture with its schema as a declaration file (`<dialect>, schema .d.ts`): optimisation 1.
// Options: --runs N, --only postgres|sqlite, --no-lsp, --no-dts.
// --check (LIM-20, scripts/bench-editor-budget.ts): the budget gate of the CI job "editor-budget". Measures only
//    the hover on the two dialect fixtures (no schema .d.ts, no completion), prints the table and exits 1
//    past the budget. --completion adds the SQL completion and its limits: 150 ms warm (EDIT-12, held,
//    #279), the hover limit after an edit.
//    --scale N multiplies the time limits; --calibrate derives N from a fixed reference workload.
import { spawnSync } from "node:child_process"
import { copyFile, mkdir, readFile, rm } from "node:fs/promises"
import { join, relative } from "node:path"
import { pathToFileURL } from "node:url"
import { performance } from "node:perf_hooks"
import { parseArgs } from "node:util"
import * as z from "zod"
import {
	REPORT_COMPLETION_AFTER,
	REPORT_HOVER_WORD,
	writeEditorFixture,
	type FixtureProject,
} from "../test/bench/editor-fixture.ts"
import { BUDGET, REFERENCE_MS, budgetFailures, cacheCostFailures, calibrate, scaleFor } from "./bench-editor-budget.ts"
import { cacheCosts, fullCacheVariant, type CacheCosts } from "./bench-editor-cache.ts"
import { lspSession, type EditorSession, type Position } from "./bench-editor-clients.ts"

const root = join(import.meta.dirname, "..")
const { values } = parseArgs({
	options: {
		runs: { type: "string", default: "5" },
		only: { type: "string" },
		"no-lsp": { type: "boolean", default: false },
		"no-dts": { type: "boolean", default: false },
		check: { type: "boolean", default: false },
		completion: { type: "boolean", default: false },
		calibrate: { type: "boolean", default: false },
		scale: { type: "string", default: "1" },
	},
})
const opts = z
	.object({
		runs: z.coerce.number().int().positive(),
		only: z.string().optional(),
		"no-lsp": z.boolean(),
		"no-dts": z.boolean(),
		check: z.boolean(),
		completion: z.boolean(),
		calibrate: z.boolean(),
		scale: z.coerce.number().positive(),
	})
	.parse(values)
const CHECK = opts.check
const RUNS = opts.runs
// The native binary itself (not the node wrapper of node_modules/.bin/tsc), so its memory is what /proc shows.
const nativeExe = join(root, "node_modules/@typescript/native/lib/getExePath.js")
const TS7_EXE: string = ((await import(pathToFileURL(nativeExe).href)) as { default: () => string }).default()

type Row = { what: string; values: Record<string, string> }
const rows: Row[] = []
const put = (what: string, column: string, value: string) => {
	let row = rows.find(r => r.what === what)
	if (!row) rows.push((row = { what, values: {} }))
	row.values[column] = value
}

const median = (xs: number[]) => {
	const s = [...xs].sort((a, b) => a - b)
	return s[Math.floor(s.length / 2)] ?? NaN
}
const ms = (x: number) => `${Math.round(x)}`

/** `tsc --extendedDiagnostics` of one fixture: instantiations, types, symbols, check time, memory. */
function compilerDiagnostics(project: FixtureProject, label: string, command: string, args: string[]) {
	const result = spawnSync(
		command,
		[...args, "--noEmit", "--extendedDiagnostics", "-p", join(project.dir, "tsconfig.json")],
		{
			encoding: "utf8",
			maxBuffer: 64 * 1024 * 1024,
		},
	)
	const out = result.stdout + result.stderr
	if (result.status !== 0)
		throw new Error(`bench:editor: ${label} failed on the ${project.name} fixture:\n${out.slice(0, 4000)}`)
	const field = (name: string) => new RegExp(`^${name}:\\s+(\\S+)`, "m").exec(out)?.[1] ?? "-"
	const column = `${project.name}`
	put(`${label} instantiations`, column, Number(field("Instantiations")).toLocaleString("en-US"))
	put(`${label} types`, column, Number(field("Types")).toLocaleString("en-US"))
	put(`${label} symbols`, column, Number(field("Symbols")).toLocaleString("en-US"))
	put(`${label} check time, s`, column, field("Check time").replace(/s$/, ""))
	put(`${label} total time, s`, column, field("Total time").replace(/s$/, ""))
	put(`${label} memory used, MB`, column, `${Math.round(Number(field("Memory used").replace(/K$/, "")) / 1024)}`)
}

/** 0-based position of `word` (its first character + `shift`) in the report file. */
function positionOf(text: string, word: string, shift: number): Position {
	const offset = text.indexOf(word) + shift
	if (offset < shift) throw new Error(`bench:editor: ${word} is not in the report file`)
	const before = text.slice(0, offset).split("\n")
	return { line: before.length - 1, character: (before.at(-1) ?? "").length }
}

async function timed<T>(f: () => Promise<T>): Promise<[number, T]> {
	const t = performance.now()
	const value = await f()
	return [performance.now() - t, value]
}

type RequestKind = "hover" | "completion" | "sql completion"

/** Cold, warm and after-edit latency of one request kind through one server kind. */
async function latency(
	project: FixtureProject,
	label: string,
	make: () => EditorSession | Promise<EditorSession>,
	kind: RequestKind,
) {
	const text = await readFile(project.reportFile, "utf8")
	const hoverAt = positionOf(text, `const ${REPORT_HOVER_WORD}`, "const ".length + 1)
	const completeAt = positionOf(text, REPORT_COMPLETION_AFTER, REPORT_COMPLETION_AFTER.length)
	const editAt = positionOf(text, "limit 50", "limit 5".length)
	const cold: number[] = []
	const warm: number[] = []
	const edited: number[] = []
	const memory: number[] = []
	let sample = ""
	for (let run = 0; run < RUNS; run++) {
		const session = await make()
		try {
			await session.start()
			const ask = async () => {
				if (kind === "hover") return session.hover(hoverAt)
				if (kind === "sql completion") return (await session.completion(editAt, true)).join(", ")
				return (await session.completion(completeAt)).join(", ")
			}
			const [c, answer] = await timed(async () => {
				await session.open()
				return ask()
			})
			cold.push(c)
			sample = answer
			warm.push((await timed(ask))[0])
			// "limit 50" becomes "limit 500" and back: the query text changes, so its type is recomputed.
			const [e] = await timed(async () => {
				await session.edit(editAt, "0", false)
				return ask()
			})
			const [e2] = await timed(async () => {
				await session.edit(editAt, "", true)
				return ask()
			})
			edited.push(e, e2)
			const peak = await session.peakMemoryMb()
			if (peak !== undefined) memory.push(peak)
		} finally {
			await session.close()
		}
	}
	if (kind === "hover" && !/revenue/.test(sample))
		throw new Error(`bench:editor: ${label} hover has no row type: ${sample.slice(0, 300)}`)
	if (kind === "completion" && !/revenue/.test(sample))
		throw new Error(`bench:editor: ${label} completion lacks revenue: ${sample.slice(0, 300)}`)
	const name = `${label} ${kind}`
	put(`${name} cold, ms`, project.name, ms(median(cold)))
	put(`${name} warm, ms`, project.name, ms(median(warm)))
	put(`${name} after edit, ms`, project.name, ms(median(edited)))
	if (memory.length > 0) put(`${label} peak RSS, MB`, project.name, ms(median(memory)))
}

function printTable(columns: string[]) {
	const header = ["measure", ...columns]
	const body = rows.map(r => [r.what, ...columns.map(c => r.values[c] ?? "-")])
	const widths = header.map((h, i) => Math.max(h.length, ...body.map(b => (b[i] ?? "").length)))
	const line = (cells: string[]) =>
		`| ${cells.map((c, i) => (i === 0 ? c.padEnd(widths[i] ?? 0) : c.padStart(widths[i] ?? 0))).join(" | ")} |`
	console.log(line(header))
	console.log(`|${widths.map((w, i) => (i === 0 ? "-".repeat(w + 2) : `${"-".repeat(w + 1)}:`)).join("|")}|`)
	for (const b of body) console.log(line(b))
}

/**
 * Optimisation 1 of #219, measured: the same project with the schema as a declaration file. `tsc --declaration`
 * prints the type of `db` (the result of the 200 applies) as a type literal, so the editor never runs the chain.
 */
async function snapshotVariant(project: FixtureProject): Promise<FixtureProject> {
	const out = join(root, ".logs/bench-editor-dts-emit")
	const dir = `${project.dir}-dts`
	await rm(out, { recursive: true, force: true })
	await rm(dir, { recursive: true, force: true })
	const emit = spawnSync(
		TS7_EXE,
		[
			"-p",
			join(project.dir, "tsconfig.json"),
			"--noEmit",
			"false",
			"--declaration",
			"--emitDeclarationOnly",
			"--rootDir",
			root,
			"--outDir",
			out,
		],
		{ encoding: "utf8" },
	)
	if (emit.status !== 0) throw new Error(`bench:editor: declaration emit failed:\n${emit.stdout}${emit.stderr}`)
	await mkdir(dir, { recursive: true })
	// The emitted file sits at the same depth below the repository, so its relative imports of src/ still resolve.
	await copyFile(join(out, relative(root, project.dir), "schema.d.ts"), join(dir, "schema.d.ts"))
	for (const file of ["report.ts", "crud.ts", "tsconfig.json"])
		await copyFile(join(project.dir, file), join(dir, file))
	await rm(out, { recursive: true, force: true })
	return {
		...project,
		name: `${project.name.replace(/, no cache$/, "")}, schema .d.ts`,
		dir,
		reportFile: join(dir, "report.ts"),
	}
}

const fixtures = (await writeEditorFixture(join(root, ".logs/bench-editor"), root))
	.filter(p => opts.only === undefined || p.name === opts.only)
	.map(p => ({ ...p, name: `${p.name}, no cache` }))
const projects: FixtureProject[] = []
const costs = new Map<string, CacheCosts>()
for (const p of fixtures) {
	projects.push(p)
	// LIM-20, TEST-22: the same fixture with the cache `dbtyper cache` writes (#457)
	const cached = await fullCacheVariant(p)
	projects.push(cached)
	costs.set(cached.name, await cacheCosts(TS7_EXE, p, cached))
	if (!(opts["no-dts"] || CHECK)) projects.push(await snapshotVariant(p))
}
for (const project of projects) {
	console.error(`bench:editor: ${project.name}: ${project.migrations} migrations in ${project.dir}`)
	// single-threaded: one checker, so memory and symbols do not depend on the core count (budget below, #227)
	compilerDiagnostics(project, "tsc 7", TS7_EXE, ["--singleThreaded"])
	const kinds: RequestKind[] = CHECK
		? ["hover", ...(opts.completion ? (["sql completion"] as const) : [])]
		: ["hover", "completion", "sql completion"]
	for (const kind of kinds) {
		if (!opts["no-lsp"])
			await latency(project, "lsp 7", () => lspSession(TS7_EXE, project.reportFile, project.dir), kind)
	}
}
console.log(
	`\nEditor speed (#219), median of ${RUNS} runs; fixture: 40 tables, 200 migrations, report query of 30 lines.\n`,
)
for (const [column, c] of costs) {
	const n = (x: number) => x.toLocaleString("en-US")
	put("hover path instantiations, no cache", column, n(c.none))
	put("hover path instantiations, full cache", column, n(c.full))
	put("hover path instantiations, 5 steps not cached", column, n(c.tail))
	put("chain instantiations, no cache", column, n(c.chain))
}
printTable(projects.map(p => p.name))
if (CHECK) {
	let scale = opts.scale
	if (opts.calibrate) {
		const reference = await calibrate(TS7_EXE, join(root, ".logs/bench-editor-reference"))
		scale = scaleFor(reference)
		console.log(
			`\ncalibration: reference workload ${Math.round(reference)} ms (reference machine ${REFERENCE_MS} ms), time limits x${scale.toFixed(2)}`,
		)
	}
	const limits = Object.entries(BUDGET.hoverAfterEditMs).map(
		([k, v]) =>
			`${k} hover after an edit <= ${Math.round(v * scale)} ms (no cache), <= ${Math.round(BUDGET.fullCacheHoverAfterEditMs * scale)} ms (full cache)`,
	)
	if (opts.completion)
		limits.push(`SQL completion warm <= ${Math.round(BUDGET.sqlCompletionMs * scale)} ms, after an edit as hover`)
	console.log(
		`\nbudget (LIM-20): ${limits.join(", ")}, peak RSS <= ${BUDGET.peakRssMb} MB; tsc 7 memory <= ${BUDGET.tsc7MemoryMb} MB, symbols <= ${BUDGET.tsc7Symbols.toLocaleString("en-US")}`,
	)
	const failures = [
		...budgetFailures(
			rows,
			projects.map(p => p.name),
			scale,
			opts.completion,
		),
		...[...costs].flatMap(([column, c]) => cacheCostFailures(column, c)),
	]
	for (const f of failures) console.error(`bench:editor --check: FAIL ${f}`)
	if (failures.length > 0) process.exit(1)
	console.log("budget: ok")
}
