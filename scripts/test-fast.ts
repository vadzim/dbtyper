// The fast test tier (#418): `npm run test:fast`, about 50 s, run on every change; the full suite runs once, in the gate.
// It type-checks src (tsconfig.json), runs monadcheck and runs the runtime tests (real-PostgreSQL tests skip without DBTYPER_PG_URL),
// and runs the cheap checks of the commit hook and CI in parallel with them: eslint and prettier on the files changed against
// GATE_BASE (the full runs take minutes), find-unused and docs:check-budget in full. Green here is never refused at a gate.
// With file arguments (`npm run test:fast -- test/x.test-d.ts`) it also type-checks just those files with the test
// config's options. Output is quiet: a log per step in `.logs/fast/`; only a failing step prints its tail.
import { execFile, spawn } from "node:child_process"
import { glob, mkdir, open, readFile, writeFile } from "node:fs/promises"
import { promisify } from "node:util"

import { skippedChecks } from "./skipped-checks.ts"

const named = process.argv.slice(2)
// A `*.skip.ts` file named after `--` is type-checked like the gate's skipped-checks job does (#460); the glob never is.
const skipped = named.filter(file => file.endsWith(".skip.ts"))
const files = named.filter(file => !skipped.includes(file))
const logDir = ".logs/fast"

const run = async (name: string, cmd: string[]): Promise<boolean> => {
	const log = `${logDir}/${name}.log`
	const out = await open(log, "w")
	const code = await new Promise<number | null>(resolve => {
		const child = spawn(cmd[0]!, cmd.slice(1), { stdio: ["ignore", out.fd, out.fd] })
		child.on("close", resolve)
	})
	await out.close()
	if (code !== 0)
		console.log(`fast: ${name} failed, ${log}:\n${(await readFile(log, "utf8")).split("\n").slice(-30).join("\n")}`)
	return code === 0
}

await mkdir(logDir, { recursive: true })
// `*.pack.test.ts` need npm pack and a network install (scratchProject): the slow tier, run by test:ci and the gate.
const runtimeTests: string[] = []
for await (const file of glob("test/**/*.test.ts", { exclude: name => name.endsWith(".pack.test.ts") }))
	runtimeTests.push(file)
const base = process.env["GATE_BASE"] ?? "origin/sqlite-pg/main-track"
const git = async (...args: string[]) => (await promisify(execFile)("git", args)).stdout.split("\n").filter(Boolean)
const changed = [
	...new Set([
		...(await git("diff", "--name-only", "--diff-filter=ACMR", base)),
		...(await git("ls-files", "--others", "--exclude-standard")),
	]),
]
const linted = changed.filter(file => /^(src|test)\/.*\.ts$/.test(file))
const steps: [string, string[]][] = [
	["typecheck", ["npx", "tsc", "--noEmit", "-p", "tsconfig.json"]],
	// the ParserMonad discipline (consume once, #463): about 6 s, and the CI test job fails on it
	["monadcheck", ["npm", "run", "--silent", "monadcheck"]],
	["runtime", ["node", "--test", ...runtimeTests]],
	["find-unused", ["npm", "run", "--silent", "find-unused"]],
	["docs-budget", ["npm", "run", "--silent", "docs:check-budget"]],
]
if (linted.length > 0) steps.push(["eslint", ["npx", "eslint", ...linted]])
if (changed.length > 0) steps.push(["prettier", ["npx", "prettier", "--check", "--ignore-unknown", ...changed]])
if (files.length > 0) {
	const config = `${logDir}/tsconfig.files.json`
	await writeFile(
		config,
		JSON.stringify({ extends: "../../tsconfig.test.json", include: files.map(file => `../../${file}`) }),
	)
	steps.push(["files", ["npx", "tsc", "--noEmit", "-p", config]])
}
if (skipped.length > 0 && !(await skippedChecks(skipped, `${logDir}/skipped.log`))) {
	console.log(`fast: FAIL skipped (${logDir}/skipped.log)`)
	process.exit(1)
}
const results = await Promise.all(steps.map(async ([name, cmd]) => [name, await run(name, cmd)] as const))
const failed = results.find(([, ok]) => !ok)
if (failed) {
	console.log(`fast: FAIL ${failed[0]} (${logDir}/${failed[0]}.log)`)
	process.exit(1)
}
console.log(`fast: ok ${[...(skipped.length > 0 ? ["skipped"] : []), ...steps.map(([name]) => name)].join(" ")}`)
