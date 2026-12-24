// The fast test tier (#418): `npm run test:fast`, about 50 s, run on every change; the full suite runs once, in the gate.
// It type-checks src (tsconfig.json) and runs the runtime tests (real-PostgreSQL tests skip without DBTYPER_PG_URL).
// With file arguments (`npm run test:fast -- test/x.test-d.ts`) it also type-checks just those files with the test
// config's options. Output is quiet: a log per step in `.logs/fast/`; only a failing step prints its tail.
import { spawn } from "node:child_process"
import { glob, mkdir, open, readFile, writeFile } from "node:fs/promises"

const files = process.argv.slice(2)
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
		console.log(`fast: ${name} failed, ${log}:\n${(await readFile(log, "utf8")).split("\n").slice(-60).join("\n")}`)
	return code === 0
}

await mkdir(logDir, { recursive: true })
// `*.pack.test.ts` need npm pack and a network install (scratchProject): the slow tier, run by test:ci and the gate.
const runtimeTests: string[] = []
for await (const file of glob("test/**/*.test.ts", { exclude: name => name.endsWith(".pack.test.ts") }))
	runtimeTests.push(file)
const steps: [string, string[]][] = [
	["typecheck", ["npx", "tsc", "--noEmit", "-p", "tsconfig.json"]],
	["runtime", ["node", "--test", ...runtimeTests]],
]
if (files.length > 0) {
	const config = `${logDir}/tsconfig.files.json`
	await writeFile(
		config,
		JSON.stringify({ extends: "../../tsconfig.test.json", include: files.map(file => `../../${file}`) }),
	)
	steps.push(["files", ["npx", "tsc", "--noEmit", "-p", config]])
}
for (const [name, cmd] of steps) {
	if (!(await run(name, cmd))) {
		console.log(`fast: FAIL ${name}`)
		process.exit(1)
	}
}
console.log(`fast: ok ${steps.map(([name]) => name).join(" ")}`)
