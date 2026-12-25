// The real-PostgreSQL job of the gate (#418): a pgvector/pgvector:pg16 container (as in test.yml), `npm run test:postgres`
// once with postgres 3 and once with postgres 4 (#141). The container is always removed. #420: each driver major is
// installed into a temporary prefix folder with its own package.json, outside the repository, and
// scripts/pg-prefix-hook.ts makes `postgres` resolve from there; `npm install --no-save postgres@N` in the repository
// used to re-resolve the whole tree (it upgraded @typescript/native and broke editor-budget). The repository's
// node_modules is never touched by this job, and the gate checks that afterwards (scripts/gate-lock.ts).
import { execFile } from "node:child_process"
import { mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { resolve } from "node:path"
import { setTimeout as sleep } from "node:timers/promises"
import { promisify } from "node:util"

const exec = promisify(execFile)
/** Runs one command of a job; its output is appended to the job's log. Returns whether it exited 0. */
export type Sh = (argv: string[], env?: Record<string, string>) => Promise<boolean>

export async function postgresJob(sh: Sh): Promise<boolean> {
	const name = `dbtyper-gate-pg-${process.pid}`
	const prefixes: string[] = []
	const started = await sh([
		"docker", "run", "-d", "--rm", "--name", name, "-p", "127.0.0.1::5432",
		"-e", "POSTGRES_USER=postgres", "-e", "POSTGRES_PASSWORD=postgres", "-e", "POSTGRES_DB=postgres",
		"pgvector/pgvector:pg16",
	]) // prettier-ignore
	try {
		if (!started) return false
		let ready = false
		for (let attempt = 0; attempt < 60 && !ready; attempt++) {
			ready = await exec("docker", ["exec", name, "pg_isready", "-U", "postgres"]).then(
				() => true,
				() => false,
			)
			if (!ready) await sleep(1000)
		}
		if (!ready) return false
		const port = (await exec("docker", ["port", name, "5432/tcp"])).stdout.match(/:(\d+)\s*$/m)?.[1]
		if (!port) return false
		// A server that accepts connections right after pg_isready may restart once while initialising; one more probe.
		await sleep(2000)
		const hook = resolve("scripts/pg-prefix-hook.ts")
		for (const major of ["3", "4"]) {
			const prefix = await mkdtemp(`${tmpdir()}/dbtyper-gate-postgres${major}-`)
			prefixes.push(prefix)
			await writeFile(`${prefix}/package.json`, JSON.stringify({ name: "dbtyper-gate-postgres", private: true }))
			const install = [
				"npm",
				"install",
				"--prefix",
				prefix,
				"--ignore-scripts",
				"--no-audit",
				"--no-fund",
				`postgres@${major}`,
			]
			const env = {
				DBTYPER_PG_URL: `postgres://postgres:postgres@127.0.0.1:${port}/postgres`,
				DBTYPER_PG_PREFIX: prefix,
				NODE_OPTIONS: `${process.env["NODE_OPTIONS"] ?? ""} --import ${hook}`.trim(),
			}
			if (!(await sh(install)) || !(await sh(["npm", "run", "test:postgres"], env))) return false
		}
		return true
	} finally {
		await sh(["docker", "rm", "-fv", name])
		for (const prefix of prefixes) await rm(prefix, { recursive: true, force: true })
	}
}
