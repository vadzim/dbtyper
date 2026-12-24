// Check LIM-8 (verification/limits.md, spec e89af0a): `npm run typecheck:stress` output contains no `TS2589`, `TS2590` or
// `TS2321`; every stress fixture asserts its row type with `expectType`, so `unknown` fails it.
// Skipped until #446 is implemented (the stress fixtures of LIM-1…LIM-6, LIM-16…LIM-18 are the limits' own fixtures, TEST-5).
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { readdir, readFile } from "node:fs/promises"
import path from "node:path"
import { describe, it } from "node:test"

const stressDir = path.join(import.meta.dirname, "..", "stress")

describe("LIM-8: the stress fixtures never hit a compiler-internal error", () => {
	// Check LIM-8: the output of `npm run typecheck:stress` has no TS2589, TS2590 or TS2321
	it("typecheck:stress output contains no TS2589, TS2590 or TS2321", () => {
		const run = spawnSync("npm", ["run", "--silent", "typecheck:stress"], { encoding: "utf8", maxBuffer: 1 << 28 })
		const output = `${run.stdout}${run.stderr}`
		assert.deepEqual(output.match(/TS(2589|2590|2321)/g) ?? [], [])
		assert.equal(run.status, 0)
	})

	// Check LIM-8: every stress fixture asserts its row type with expectType
	it("every stress fixture asserts with expectType", async () => {
		const files = (await readdir(stressDir)).filter(name => name.endsWith(".test-d.ts"))
		assert.ok(files.length > 0)
		const sources = await Promise.all(
			files.map(async name => [name, await readFile(path.join(stressDir, name), "utf8")] as const),
		)
		const without = sources.filter(([, source]) => !source.includes("expectType")).map(([name]) => name)
		assert.deepEqual(without, [])
	})
})
