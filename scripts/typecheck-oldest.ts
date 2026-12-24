// The oldest-TypeScript check (#402, #403): type-checks exactly the files of tsconfig.test.json with the lowest
// compiler the `typescript` peer range allows (TypeScript 6.0.2). TypeScript 6 checks in one JS heap and the whole
// test project does not fit in CI's, so the files are dealt into PARTS programs of about equal weight and the programs
// run one after the other, each in its own process. The split is computed here from the file list `tsc --showConfig`
// expands, so a new test file lands in a part by itself and coverage cannot drift from tsconfig.test.json.
// Weight is the file's byte size: type count follows source size closely enough for balancing (the heap grows with
// types, not files; measure with `tsc --extendedDiagnostics`), and it needs no extra compiler run.
// Run: npm run typecheck:oldest-ts   (env OLDEST_TS_PARTS overrides the part count, OLDEST_TS_DRY=1 only prints the split)
import { execFile } from "node:child_process"
import { mkdir, rm, stat, writeFile } from "node:fs/promises"
import { promisify } from "node:util"
import * as z from "zod"

const run = promisify(execFile)
const parts = Number(process.env["OLDEST_TS_PARTS"] ?? 4)
const scratch = ".logs/oldest-ts"

const shown = await run("npx", ["tsc", "--showConfig", "-p", "tsconfig.test.json"], { maxBuffer: 1 << 26 })
const { files } = z.object({ files: z.array(z.string()) }).parse(JSON.parse(shown.stdout))

const weighted = await Promise.all(files.map(async file => ({ file, size: (await stat(file)).size })))
// Longest-processing-time first: biggest file into the currently lightest part.
const buckets = Array.from({ length: parts }, () => ({ weight: 0, files: [] as string[] }))
for (const { file, size } of weighted.toSorted((a, b) => b.size - a.size || a.file.localeCompare(b.file))) {
	const lightest = buckets.reduce((best, bucket) => (bucket.weight < best.weight ? bucket : best))
	lightest.weight += size
	lightest.files.push(file)
}

await rm(scratch, { recursive: true, force: true })
await mkdir(scratch, { recursive: true })
let failed = false
for (const [index, bucket] of buckets.entries()) {
	const config = `${scratch}/part-${index + 1}.json`
	// "files" are relative to the config, which sits two folders below the repository root.
	await writeFile(
		config,
		JSON.stringify({ extends: "../../tsconfig.json", files: bucket.files.sort().map(f => `../../${f}`) }),
	)
	console.log(`part ${index + 1}/${parts}: ${bucket.files.length} files, ${bucket.weight} bytes`)
	if (process.env["OLDEST_TS_DRY"]) continue
	try {
		await run("npx", ["--yes", "-p", "@typescript/typescript6@6.0.2", "tsc6", "--noEmit", "-p", config], {
			maxBuffer: 1 << 26,
		})
	} catch (error) {
		failed = true
		const { stdout, stderr } = z.object({ stdout: z.string(), stderr: z.string() }).parse(error)
		console.log(stdout + stderr)
	}
}
await rm(scratch, { recursive: true, force: true })
if (failed) process.exitCode = 1
