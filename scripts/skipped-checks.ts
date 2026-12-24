// The `*.test-d.skip.ts` files (Checks written before their feature) are type-checked, but their errors are expected.
// Shared by the gate's "skipped-checks" job and `npm run test:fast -- <file>` (#460).
import { execFile } from "node:child_process"
import { mkdir, writeFile } from "node:fs/promises"
import { promisify } from "node:util"
import * as z from "zod"

const exec = promisify(execFile)

/** Type-checks `files` (any iterable, sorted here) with the root config; true unless tsc crashed or the config is wrong. */
export async function skippedChecks(files: AsyncIterable<string> | Iterable<string>, log: string): Promise<boolean> {
	const list: string[] = []
	for await (const file of files) list.push(file)
	if (list.length === 0) return true
	const logDir = log.slice(0, log.lastIndexOf("/"))
	await mkdir(logDir, { recursive: true })
	const config = `${logDir}/skipped-tsconfig.json`
	// The config sits two folders below the repository root; `include: []` stops the inherited include.
	await writeFile(
		config,
		JSON.stringify({ extends: "../../tsconfig.json", include: [], files: list.sort().map(f => `../../${f}`) }),
	)
	const { stdout, failed } = await exec("npx", ["tsc", "--noEmit", "-p", config], { maxBuffer: 1 << 26 }).then(
		r => ({ stdout: r.stdout, failed: false }),
		(error: unknown) => ({ stdout: z.object({ stdout: z.string() }).parse(error).stdout, failed: true }),
	)
	await writeFile(log, stdout)
	const errors = stdout.split("\n").filter(line => /: error TS\d+:/.test(line)).length
	console.log(`skipped Checks: ${errors} errors (${list.length} files, ${log})`)
	// Errors in the files are expected; a crash or a config error (TS5xxx) is not.
	return !(failed && errors === 0) && !/error TS5\d{3}/.test(stdout)
}
