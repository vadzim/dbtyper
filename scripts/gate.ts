// The gate (#418): one command that runs what CI runs, so a change is never delivered green locally and red in CI
// (#402 was red a week; 98f873c8 broke the quick starts; 965ad865 hit TS2589 in the editor budget). It always runs the
// base jobs and adds the conditional ones from the changed paths (see docs/TESTING.md). Output is quiet: each job writes
// `.logs/gate/<job>.log`; the LAST line is `gate: ok <jobs>` or `gate: FAIL <job>`, and the exit code matches.
// Run: npm run gate   (env GATE_BASE: ref to diff against, default origin/sqlite-pg/main-track; GATE_ALL=1 runs every
// job; GATE_WRAP: command prefix for every job, for example `nice -n 19`; GATE_ONLY=a,b runs only the named jobs)
import { execFile, spawn } from "node:child_process"
import { glob, mkdir, open, readFile, rm, writeFile } from "node:fs/promises"
import { promisify } from "node:util"
import * as z from "zod"
import { lockMismatches } from "./gate-lock.ts"
import { postgresJob, type Sh } from "./gate-postgres.ts"

const exec = promisify(execFile)
const base = process.env["GATE_BASE"] ?? "origin/sqlite-pg/main-track"
const all = process.env["GATE_ALL"] === "1"
const only = process.env["GATE_ONLY"]?.split(",")
const wrap = (process.env["GATE_WRAP"] ?? "").split(/\s+/).filter(Boolean)
const logDir = ".logs/gate"

type Job = { name: string; when: (changed: string[]) => boolean; run: (sh: Sh, log: string) => Promise<boolean> }

const any = (re: RegExp) => (changed: string[]) => changed.some(file => re.test(file))
const always = () => true
const npm =
	(...args: string[]): ((sh: Sh) => Promise<boolean>) =>
	sh =>
		sh(["npm", "run", ...args])

const jobs: Job[] = [
	{ name: "build", when: always, run: npm("build") },
	{ name: "test-ci", when: always, run: npm("--silent", "test:ci") },
	{
		name: "migrations-tests",
		when: always,
		run: sh => sh(["node", "--test", "test/**/*.test.ts"], { DBTYPER_TEST_MIGRATIONS: "1" }),
	},
	{
		name: "oldest-ts",
		when: always,
		run: sh => sh(["npm", "run", "typecheck:oldest-ts"], { NODE_OPTIONS: "--max-old-space-size=3072" }),
	},
	{
		name: "nest-node22",
		when: always,
		run: sh => sh(["npx", "-y", "node@22", "--import", "tsx", "--test", "packages/dbtyper-nest/test/*.test.ts"]),
	},
	{ name: "skipped-checks", when: always, run: (_sh, log) => skippedChecks(log) },
	// LIM-8: the stress type-check has no compiler-internal error; it type-checks the stress files again (minutes).
	{
		name: "stress-internal-errors",
		when: any(/^(src\/|test\/stress\/|tsconfig)/),
		run: npm("--silent", "test:lim-8"),
	},
	// The real-PostgreSQL job of test.yml: pgvector/pgvector:pg16, postgres 3 and 4 (#141).
	{
		name: "real-postgres",
		when: any(/^(src\/postgres\/|test\/runtime\/|scripts\/(test-real-postgres|gate-postgres|pg-prefix-hook)\.ts$)/),
		run: postgresJob,
	},
	// DOC-5 (#398): the packed packages run the quick starts; package.json files and packaging decide what is packed.
	{
		name: "quick-starts",
		when: any(
			/(^|\/)package\.json$|^package-lock\.json$|^tsconfig\.build\.json$|^scripts\/(check-packaging|docs-quick-start)\.ts$|^docs\/QUICK-START\.md$/,
		),
		run: npm("docs:quick-start"),
	},
	// RUN-20 (#141): the packed package's three entry points, and a project without `postgres` installed.
	{
		name: "packed-entry-points",
		when: any(
			/(^|\/)package\.json$|^package-lock\.json$|^tsconfig\.build\.json$|^scripts\/(check-packaging|packed-entry-points)\.ts$|^src\/(postgres\/|sqlite\/)?index\.ts$/,
		),
		run: npm("test:packed-entry-points"),
	},
	// LIM-20 (#219): the editor-speed budget; type-level code of the core, migrations, views and DDL moves it (965ad865).
	{
		name: "editor-budget",
		when: any(/^src\/core\/|^src\/parser\/.*(migration|view|ddl|create|alter|drop|rename)|^scripts\/bench-editor/),
		run: sh => sh(["npm", "run", "bench:editor:check", "--", "--ts6-rss-mb", "2500"]),
	},
]

/** The `*.test-d.skip.ts` files (Checks written before their feature) are type-checked, but their errors are expected. */
async function skippedChecks(log: string): Promise<boolean> {
	const files: string[] = []
	for await (const file of glob("test/**/*.test-d.skip.ts")) files.push(file)
	if (files.length === 0) return true
	const config = `${logDir}/skipped-tsconfig.json`
	// The config sits two folders below the repository root; `include: []` stops the inherited include.
	await writeFile(
		config,
		JSON.stringify({ extends: "../../tsconfig.json", include: [], files: files.sort().map(f => `../../${f}`) }),
	)
	const { stdout, failed } = await exec("npx", ["tsc", "--noEmit", "-p", config], { maxBuffer: 1 << 26 }).then(
		r => ({ stdout: r.stdout, failed: false }),
		(error: unknown) => ({ stdout: z.object({ stdout: z.string() }).parse(error).stdout, failed: true }),
	)
	await writeFile(log, stdout)
	const errors = stdout.split("\n").filter(line => /: error TS\d+:/.test(line)).length
	console.log(`skipped Checks: ${errors} errors (${files.length} files, ${log})`)
	// Errors in the files are expected; a crash or a config error (TS5xxx) is not.
	return !(failed && errors === 0) && !/error TS5\d{3}/.test(stdout)
}

async function changedFiles(): Promise<string[]> {
	const git = async (...args: string[]) =>
		(await exec("git", args).catch(() => ({ stdout: "" }))).stdout.split("\n").filter(Boolean)
	const head = await git("rev-parse", "--verify", "HEAD^2")
	return [
		...new Set([
			...(await git("diff", "--name-only", `${base}...HEAD`)),
			...(await git("diff", "--name-only", "HEAD")), // uncommitted changes
			// What a merge brought in: the first parent to HEAD, when HEAD is a merge commit.
			...(head.length > 0 ? await git("diff", "--name-only", "HEAD^1", "HEAD") : []),
		]),
	]
}

function makeSh(logPath: string): Sh {
	return async (argv, env = {}) => {
		const handle = await open(logPath, "a")
		await handle.write(
			`$ ${Object.entries(env)
				.map(([k, v]) => `${k}=${v} `)
				.join("")}${argv.join(" ")}\n`,
		)
		const [cmd = "", ...args] = [...wrap, ...argv]
		const child = spawn(cmd, args, { stdio: ["ignore", handle.fd, handle.fd], env: { ...process.env, ...env } })
		const code = await new Promise<number>(resolve => {
			child.on("error", () => resolve(127))
			child.on("close", c => resolve(c ?? 1))
		})
		await handle.write(`exit ${code}\n`)
		await handle.close()
		return code === 0
	}
}

async function main(): Promise<void> {
	await rm(logDir, { recursive: true, force: true })
	await mkdir(logDir, { recursive: true })
	const changed = await changedFiles()
	const selected = jobs.filter(j => (only ? only.includes(j.name) : all || j.when(changed)))
	const done: string[] = []
	for (const job of selected) {
		const log = `${logDir}/${job.name}.log`
		const started = Date.now()
		await writeFile(log, "")
		const ok = await job.run(makeSh(log), log).catch(async (error: unknown) => {
			await writeFile(log, `${await readFile(log, "utf8")}\n${String(error)}\n`)
			return false
		})
		console.log(`[gate] ${job.name} ${ok ? "ok" : "FAILED"} in ${Math.round((Date.now() - started) / 1000)}s`)
		if (!ok) {
			console.log((await readFile(log, "utf8")).split("\n").slice(-40).join("\n"))
			console.log(`gate: FAIL ${job.name}`)
			process.exitCode = 1
			return
		}
		done.push(job.name)
	}
	// #420: no job may have changed the installed tree.
	const drift = await lockMismatches()
	if (drift.length > 0) {
		console.log(
			`${drift.slice(0, 20).join("\n")}\nnode_modules no longer matches package-lock.json (a job changed it)`,
		)
		console.log("gate: FAIL node-modules-lock")
		process.exitCode = 1
		return
	}
	console.log(`gate: ok ${done.join(" ")}`)
}

await main()
