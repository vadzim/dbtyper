// The editor-speed budget of LIM-20, checked by `npm run bench:editor -- --check` (CI job "editor-budget").
// On the #219 fixture, per dialect, the median of the runs: hover after an edit at most 2 s with TypeScript 7 (the
// `tsgo` language server) and at most 5 s with TypeScript 6 (`tsserver`), peak resident memory at most 1.5 GB;
// `tsc 7 --singleThreaded` memory and symbols of each fixture under BUDGET.tsc7MemoryMb and tsc7Symbols (#227).
// These are the laptop figures and are never loosened here (LIM-15). A slower or noisier machine scales the TIME
// limits by a calibration factor (`--scale N`, or `--calibrate`: see below), never the memory limit; `--ts6-rss-mb N` raises the memory limit of tsserver 6 alone (its V8 heap grows with the
// machine: 1.3-1.4 GB on the laptop, 1.7-2.1 GB on the CI runner), documented in DECISIONS.md.
import { spawnSync } from "node:child_process"
import { mkdir, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { performance } from "node:perf_hooks"

type TableRow = { what: string; values: Record<string, string> }

/** LIM-20: the budget, by server label of bench-editor.ts. */
export const BUDGET = {
	hoverAfterEditMs: { "lsp 7": 2000, "tsserver 6": 5000 } as Record<string, number>,
	peakRssMb: 1500,
	/**
	 * EDIT-12 (held spec PR #38), #279: a completion request inside a query string. Warm only: after an edit the
	 * request first rebuilds the migration chain, as a hover does, so it gets the hover limit (SPEC-Q EDIT-12, took A).
	 */
	sqlCompletionMs: 150,
	/**
	 * #227: `tsc 7 --singleThreaded` memory and symbols of each fixture, about 10% above the figures of #227 (448 MB
	 * and 910k symbols on the SQLite fixture). Unlike time and TypeScript 6 memory they repeat to 0.1% on any machine,
	 * so they are not scaled. Instantiations alone missed #338: it cut them by 2% while adding 39% symbols and 24%
	 * memory (a union-of-tuples test per token).
	 */
	tsc7MemoryMb: 495,
	tsc7Symbols: 1_000_000,
}

/**
 * The reference workload of `--calibrate`: a fixed type-level program (no dbtyper code), checked by the TypeScript 7
 * compiler. Its wall time on the reference machine (the laptop the budget was measured on) is REFERENCE_MS; on another
 * machine the ratio is the factor by which the time limits grow (never below 1: a faster machine gets no tighter limit).
 */
export const REFERENCE_MS = 170

function referenceProgram(): string {
	const lines = [
		"type Add<A extends unknown[], B extends unknown[]> = [...A, ...B]",
		"type Build<N extends number, A extends unknown[] = []> = A['length'] extends N ? A : Build<N, [...A, unknown]>",
		"type Keys<T> = { [K in keyof T]: K extends string ? `${K}_x` : never }[keyof T]",
	]
	for (let i = 0; i < 60; i++) {
		lines.push(`type R${i} = Build<${200 + i}>['length']`)
		lines.push(`type T${i} = { ${Array.from({ length: 80 }, (_, j) => `f${j}_${i}: ${j}`).join("; ")} }`)
		lines.push(`const k${i}: Keys<T${i}> = "f${i % 80}_${i}_x"`)
		lines.push(`const a${i}: Add<Build<20>, Build<${i + 1}>>["length"] = ${20 + i + 1}`)
	}
	return lines.join("\n")
}

/** Median wall time in ms of the reference workload with the TypeScript 7 executable (3 runs). */
export async function calibrate(tsExe: string, dir: string): Promise<number> {
	await mkdir(dir, { recursive: true })
	await writeFile(join(dir, "reference.ts"), referenceProgram())
	await writeFile(
		join(dir, "tsconfig.json"),
		JSON.stringify({
			compilerOptions: { strict: true, noEmit: true, target: "es2022", types: [] },
			files: ["reference.ts"],
		}),
	)
	const times: number[] = []
	for (let run = 0; run < 3; run++) {
		const t = performance.now()
		const result = spawnSync(tsExe, ["-p", join(dir, "tsconfig.json")], { encoding: "utf8" })
		if (result.status !== 0)
			throw new Error(`bench:editor: the reference workload failed:\n${result.stdout}${result.stderr}`)
		times.push(performance.now() - t)
	}
	return times.sort((a, b) => a - b)[1] ?? NaN
}

/** Scale factor from a calibration time: at least 1. */
export const scaleFor = (measuredMs: number) => Math.max(1, measuredMs / REFERENCE_MS)

const num = (text: string | undefined) => (text === undefined ? NaN : Number(text))

/** The failures of `rows` against the budget (each dialect column in `columns`), time limits times `scale`. */
export function budgetFailures(
	rows: TableRow[],
	columns: string[],
	scale: number,
	rssLimits: Record<string, number>,
	sqlCompletion = false,
): string[] {
	const failures: string[] = []
	for (const column of columns) {
		const memory = num(rows.find(r => r.what === "tsc 7 memory used, MB")?.values[column])
		if (!(memory <= BUDGET.tsc7MemoryMb))
			failures.push(`${column}: tsc 7 memory ${memory} MB > ${BUDGET.tsc7MemoryMb} MB`)
		const symbols = num(rows.find(r => r.what === "tsc 7 symbols")?.values[column]?.replaceAll(",", ""))
		if (!(symbols <= BUDGET.tsc7Symbols))
			failures.push(`${column}: tsc 7 symbols ${symbols} > ${BUDGET.tsc7Symbols}`)
		for (const [label, limit] of Object.entries(BUDGET.hoverAfterEditMs)) {
			const value = num(rows.find(r => r.what === `${label} hover after edit, ms`)?.values[column])
			const max = limit * scale
			if (!(value <= max))
				failures.push(`${column}: ${label} hover after an edit ${value} ms > ${Math.round(max)} ms`)
			const rss = num(rows.find(r => r.what === `${label} peak RSS, MB`)?.values[column])
			const rssMax = rssLimits[label] ?? BUDGET.peakRssMb
			if (!(rss <= rssMax)) failures.push(`${column}: ${label} peak RSS ${rss} MB > ${rssMax} MB`)
			if (sqlCompletion)
				for (const [when, ms] of [
					["warm", BUDGET.sqlCompletionMs],
					["after edit", limit],
				] as const) {
					const value = num(rows.find(r => r.what === `${label} sql completion ${when}, ms`)?.values[column])
					if (!(value <= ms * scale))
						failures.push(
							`${column}: ${label} SQL completion ${when} ${value} ms > ${Math.round(ms * scale)} ms`,
						)
				}
		}
	}
	return failures
}
