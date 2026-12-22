// The real-PostgreSQL job of the gate (#418): a pgvector/pgvector:pg16 container (as in test.yml), `npm run test:postgres`
// once with postgres 3 and once with postgres 4 (#141). The container is always removed, and the `postgres` package
// that was installed is put back, so the job leaves node_modules as it found it.
import { execFile } from "node:child_process"
import { readFile } from "node:fs/promises"
import { setTimeout as sleep } from "node:timers/promises"
import { promisify } from "node:util"
import * as z from "zod"

const exec = promisify(execFile)
/** Runs one command of a job; its output is appended to the job's log. Returns whether it exited 0. */
export type Sh = (argv: string[], env?: Record<string, string>) => Promise<boolean>

export async function postgresJob(sh: Sh): Promise<boolean> {
	const name = `dbtyper-gate-pg-${process.pid}`
	const installed = z
		.object({ version: z.string() })
		.parse(JSON.parse(await readFile("node_modules/postgres/package.json", "utf8"))).version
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
		const env = { DBTYPER_PG_URL: `postgres://postgres:postgres@127.0.0.1:${port}/postgres` }
		// A server that accepts connections right after pg_isready may restart once while initialising; one more probe.
		await sleep(2000)
		for (const major of ["3", "4"]) {
			const install = ["npm", "install", "--no-save", "--ignore-scripts", `postgres@${major}`]
			if (!(await sh(install)) || !(await sh(["npm", "run", "test:postgres"], env))) return false
		}
		return true
	} finally {
		await sh(["npm", "install", "--no-save", "--ignore-scripts", `postgres@${installed}`])
		await sh(["docker", "rm", "-f", name])
	}
}
