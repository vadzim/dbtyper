// The editor-speed budget of LIM-20, checked by `npm run bench:editor -- --check` (CI job "editor-budget").
// On the #219 fixture, per dialect, the median of the runs: hover after an edit at most 2 s with TypeScript 7 (the
// native language server), peak resident memory at most 1.5 GB;
// `tsc 7 --singleThreaded` memory and symbols of each fixture under BUDGET.tsc7MemoryMb and tsc7Symbols (#227).
// These are the laptop figures and are never loosened here (LIM-15). A slower or noisier machine scales the TIME
// limits by a calibration factor (`--scale N`, or `--calibrate`: see below), never the memory limit.
import { spawnSync } from "node:child_process"
import { mkdir, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { performance } from "node:perf_hooks"

type TableRow = { what: string; values: Record<string, string> }

/** LIM-20: the budget, by server label of bench-editor.ts. */
export const BUDGET = {
	hoverAfterEditMs: { "lsp 7": 2000 } as Record<string, number>,
	/** LIM-20: with the full schema cache (the `<dialect>, full cache` columns, #457). */
	fullCacheHoverAfterEditMs: 500,
	/** LIM-20: the hover path's instantiations with a full cache, as a share of those with none. */
	fullCacheCostShare: 0.25,
	/** LIM-21: a step checked after the cached ones costs at most this times a step of the chain with no cache. */
	uncachedStepFactor: 2,
	/**
	 * TEST-22's ratchet (#462): the hover path's instantiations of each variant, recorded. They are exact and do not
	 * depend on machine load, unlike wall time (a reference-program scale swung x1.43 to x4.67); the count may be at
	 * most 20% above. Lowered after each improvement, raised only by a commit that changes nothing else and says what
	 * costs the extra work. Wall time stays a coarse ceiling (the limits above).
	 */
	recordedHoverInstantiations: {
		"postgres, no cache": 1_433_775,
		"postgres, full cache": 212_973,
		"sqlite, no cache": 1_672_913,
		"sqlite, full cache": 194_167,
	} as Record<string, number>,
	peakRssMb: 1500,
	/**
	 * EDIT-12 (held), #279: a completion request inside a query string. Warm only: after an edit the
	 * request first rebuilds the migration chain, as a hover does, so it gets the hover limit (SPEC-Q EDIT-12, took A).
	 */
	sqlCompletionMs: 150,
	/**
	 * #227: `tsc 7 --singleThreaded` memory and symbols of each fixture, about 10% above the figures of #227 (448 MB
	 * and 910k symbols on the SQLite fixture). Unlike time they repeat to 0.1% on any machine,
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
export function budgetFailures(rows: TableRow[], columns: string[], scale: number, sqlCompletion = false): string[] {
	const failures: string[] = []
	for (const column of columns) {
		const memory = num(rows.find(r => r.what === "tsc 7 memory used, MB")?.values[column])
		if (!(memory <= BUDGET.tsc7MemoryMb))
			failures.push(`${column}: tsc 7 memory ${memory} MB > ${BUDGET.tsc7MemoryMb} MB`)
		const symbols = num(rows.find(r => r.what === "tsc 7 symbols")?.values[column]?.replaceAll(",", ""))
		if (!(symbols <= BUDGET.tsc7Symbols))
			failures.push(`${column}: tsc 7 symbols ${symbols} > ${BUDGET.tsc7Symbols}`)
		for (const [label, noCacheLimit] of Object.entries(BUDGET.hoverAfterEditMs)) {
			const limit = column.endsWith("full cache") ? BUDGET.fullCacheHoverAfterEditMs : noCacheLimit
			const value = num(rows.find(r => r.what === `${label} hover after edit, ms`)?.values[column])
			const max = limit * scale
			if (!(value <= max))
				failures.push(`${column}: ${label} hover after an edit ${value} ms > ${Math.round(max)} ms`)
			const rss = num(rows.find(r => r.what === `${label} peak RSS, MB`)?.values[column])
			if (!(rss <= BUDGET.peakRssMb))
				failures.push(`${column}: ${label} peak RSS ${rss} MB > ${BUDGET.peakRssMb} MB`)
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

/** LIM-20's share and LIM-21's step factor for one full-cache column (scripts/bench-editor-cache.ts measures them). */
export function cacheCostFailures(
	column: string,
	c: { chain: number; none: number; full: number; tail: number; steps: number },
): string[] {
	const failures: string[] = []
	const dialect = column.replace(", full cache", "")
	for (const [variant, count] of [
		[`${dialect}, no cache`, c.none],
		[column, c.full],
	] as const) {
		const recorded = BUDGET.recordedHoverInstantiations[variant]
		if (recorded !== undefined && !(count <= recorded * 1.2))
			failures.push(`${variant}: hover path ${count} instantiations > 120% of the recorded ${recorded} (TEST-22)`)
	}
	if (!(c.full <= c.none * BUDGET.fullCacheCostShare))
		failures.push(
			`${column}: hover path ${c.full} instantiations > ${BUDGET.fullCacheCostShare} x ${c.none} with no cache`,
		)
	const step = (c.tail - c.full) / 5
	const live = c.chain / c.steps
	if (!(step <= BUDGET.uncachedStepFactor * live))
		failures.push(
			`${column}: a step after the cache ${Math.round(step)} instantiations > ${BUDGET.uncachedStepFactor} x ${Math.round(live)} (LIM-21)`,
		)
	return failures
}
