// `npm run typecheck:bench` (TEST-10, #447): the type-check cost budget of LIM-12…LIM-15. Writes the fixtures of
// test/bench/typecheck-budget.ts to .logs/typecheck-bench-<name>, counts the instantiations of `tsc --singleThreaded` over each
// (the gate, TEST-20), prints the check time beside them (never a failure) and compares the counts with the budget and
// with test/bench/baseline.json. `--update` rewrites the baseline from this run.
import { mkdir, readFile, rm, writeFile } from "node:fs/promises"
import { join } from "node:path"
import * as z from "zod"
import { checkCost } from "../test/bench/per-query-cost.ts"
import { BUDGET, baseFile, limitErrorFile, longFile, queriesFile, schemaFile } from "../test/bench/typecheck-budget.ts"

const root = join(import.meta.dirname, "..")
const baselinePath = join(root, "test/bench/baseline.json")
const baselineShape = z.record(z.string(), z.number())
const QUERIES = 100

type Figure = { name: string; check: string; instantiations: number; ms: number; limit: number; limitMs: number }

/** Writes `schema.ts` and the given files into a fresh folder and measures each file's cost less the schema's own. */
async function measure(
	name: string,
	schema: string,
	files: Record<string, string>,
): Promise<Record<string, { instantiations: number; ms: number }>> {
	const dir = join(root, ".logs", `typecheck-bench-${name}`)
	await rm(dir, { recursive: true, force: true })
	await mkdir(dir, { recursive: true })
	await writeFile(join(dir, "schema.ts"), schema)
	await writeFile(join(dir, "base.ts"), baseFile)
	const base = await checkCost(dir, "base")
	const result: Record<string, { instantiations: number; ms: number }> = {
		base: { instantiations: base.instantiations, ms: base.checkSeconds * 1000 },
	}
	for (const [file, text] of Object.entries(files)) {
		await writeFile(join(dir, `${file}.ts`), text)
		const cost = await checkCost(dir, file)
		result[file] = {
			instantiations: cost.instantiations - base.instantiations,
			ms: (cost.checkSeconds - base.checkSeconds) * 1000,
		}
	}
	return result
}

async function figures(): Promise<Figure[]> {
	const typical = await measure("typical-query", schemaFile(20, 20), { queries: queriesFile(QUERIES) })
	const large = await measure("large-schema", schemaFile(200, 50), { queries: queriesFile(10) })
	const long = await measure("long-statement", schemaFile(20, 20), { long: longFile })
	const limit = await measure("limit-error", schemaFile(20, 20), { limit: limitErrorFile })
	const per = (x: { instantiations: number; ms: number }, n: number) => ({
		instantiations: Math.round(x.instantiations / n),
		ms: x.ms / n,
	})
	const q = BUDGET.typicalQuery
	const rows = [
		["LIM-12", "typical query (per query of 100)", per(typical.queries!, QUERIES), q.instantiations, q.ms],
		[
			"LIM-13",
			"large schema chain (200 tables, 50 steps)",
			large.base!,
			BUDGET.largeSchema.instantiations,
			BUDGET.largeSchema.ms,
		],
		[
			"LIM-13",
			"typical query on the large schema (per query of 10)",
			per(large.queries!, 10),
			q.instantiations,
			q.ms,
		],
		["LIM-14", "1,000-token statement", long.long!, BUDGET.longStatement.instantiations, BUDGET.longStatement.ms],
		[
			"LIM-11",
			"file with a 1,001-token query and a typical one",
			limit.limit!,
			BUDGET.longStatement.instantiations + q.instantiations,
			BUDGET.longStatement.ms + q.ms,
		],
	] as const
	return rows.map(([check, name, x, limitInstantiations, limitMs]) => ({
		name,
		check,
		instantiations: x.instantiations,
		ms: Math.round(x.ms * 10) / 10,
		limit: limitInstantiations,
		limitMs,
	}))
}

const all = await figures()
const baseline = baselineShape.parse(JSON.parse(await readFile(baselinePath, "utf8").catch(() => "{}")))
if (process.argv.includes("--update")) {
	await writeFile(
		baselinePath,
		`${JSON.stringify(Object.fromEntries(all.map(f => [f.name, f.instantiations])), null, "\t")}\n`,
	)
	console.log(`typecheck:bench: baseline written to ${baselinePath}`)
}
const failures: string[] = []
console.log("| Check | Figure | Instantiations | Budget | Baseline | Check time, ms | Time budget, ms |")
console.log("|---|---|---:|---:|---:|---:|---:|")
for (const f of all) {
	const base = process.argv.includes("--update") ? f.instantiations : baseline[f.name]
	console.log(
		`| ${f.check} | ${f.name} | ${f.instantiations} | ${f.limit} | ${base ?? "-"} | ${f.ms} | ${f.limitMs} |`,
	)
	if (f.instantiations > f.limit)
		failures.push(`${f.check}: ${f.name}: ${f.instantiations} instantiations over the budget ${f.limit}`)
	if (base === undefined)
		failures.push(`LIM-15: ${f.name} has no figure in test/bench/baseline.json (run with --update)`)
	else if (f.instantiations > base * (1 + BUDGET.baselineRise))
		failures.push(
			`LIM-15: ${f.name}: ${f.instantiations} instantiations over ${base} (the baseline) by more than 5%; update baseline.json in the same change if it is meant`,
		)
}
for (const failure of failures) console.error(`typecheck:bench: ${failure}`)
process.exit(failures.length === 0 ? 0 : 1)
