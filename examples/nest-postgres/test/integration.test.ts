import assert from "node:assert/strict"
import { execSync, spawn } from "node:child_process"
import path from "node:path"
import { describe, it } from "node:test"
import postgres from "postgres"
import * as z from "zod"

import { createExampleApp } from "../src/sample-app.ts"

const exampleRoot = path.resolve(import.meta.dirname, "..")

// DBTYPER_PG_URL: an already running PostgreSQL (CI service container): then docker compose is not used.
const env = z
	.object({
		DBTYPER_PG_URL: z.string().optional(),
		DATABASE_URL: z.string().optional(),
		CI: z.string().optional(),
		RUN_TYPED_PG_INTEGRATION: z.string().optional(),
	})
	.parse(process.env)
const externalUrl = env.DBTYPER_PG_URL
const databaseUrl =
	externalUrl ?? env.DATABASE_URL ?? "postgresql://postgres:postgres@127.0.0.1:54334/dbtyper_nest_example"

/** Run when CI is set or explicitly opted in (requires Docker, or DBTYPER_PG_URL for a running PostgreSQL). */
const runIntegration = externalUrl !== undefined || env.CI === "true" || env.RUN_TYPED_PG_INTEGRATION === "1"

function compose(args: string, stdio: "inherit" | "pipe") {
	if (externalUrl !== undefined) return
	execSync(`docker compose ${args}`, { cwd: exampleRoot, stdio })
}

/** `pg_isready` is not enough; wait until the driver can run `SELECT 1`. */
async function waitForPostgresAcceptingConnections(timeoutMs = 90_000) {
	const deadline = Date.now() + timeoutMs
	while (Date.now() < deadline) {
		const sql = postgres(databaseUrl, { max: 1 })
		try {
			await sql`select 1 as ok`
			await sql.end({ timeout: 5 })
			return
		} catch {
			await sql.end({ timeout: 2 }).catch(() => {})
			await new Promise<void>(resolve => {
				setTimeout(resolve, 400)
			})
		}
	}
	throw new Error("Postgres did not accept connections in time")
}

async function waitForUsersJson(baseUrl: string, timeoutMs = 30_000) {
	const deadline = Date.now() + timeoutMs
	while (Date.now() < deadline) {
		try {
			const res = await fetch(`${baseUrl}/users`)
			if (res.ok) {
				return z.array(z.object({ email: z.string() })).parse(await res.json())
			}
		} catch {
			/* server still starting */
		}
		await new Promise<void>(resolve => {
			setTimeout(resolve, 200)
		})
	}
	throw new Error("GET /users did not succeed in time")
}

describe(
	"nest-postgres docker integration (reset → up → migrate → app-cli → typed query → Nest)",
	{ skip: !runIntegration, timeout: 240_000 },
	() => {
		it("migrations, app-cli stdout, compile-time query(), Nest GET /users", async () => {
			compose("down -v --remove-orphans", "inherit")
			compose("up -d", "inherit")
			await waitForPostgresAcceptingConnections()

			execSync("npx tsx scripts/migrate.ts", {
				cwd: exampleRoot,
				stdio: "inherit",
				env: { ...process.env, DATABASE_URL: databaseUrl },
			})

			const appCliStdout = execSync("npx tsx src/app-cli.ts", {
				cwd: exampleRoot,
				encoding: "utf8",
				env: { ...process.env, DATABASE_URL: databaseUrl },
			})
			assert.match(appCliStdout, /alice@example\.com/)
			assert.match(appCliStdout, /bob@example\.com/)

			const { app, sql } = await createExampleApp(databaseUrl)
			try {
				const rows = await app.query("select email, display_name from auth.users order by email;")
				assert.ok(Array.isArray(rows))
				assert.ok(rows.length >= 2)
				const emails = (rows as { email: string }[]).map(r => r.email).sort()
				assert.deepEqual(emails.slice(0, 2), ["alice@example.com", "bob@example.com"])
			} finally {
				await sql.end({ timeout: 5 })
			}

			const port = "3099"
			// node itself (not `npx tsx`): SIGTERM to an npx/tsx wrapper can leave the Nest server running as an orphan that
			// keeps the inherited stdout pipe open, so that the whole test run (and the CI job) never ends. Own process
			// group (detached) so that the whole tree can be killed in the end.
			const child = spawn(process.execPath, ["--import", "tsx", "src/main.ts"], {
				cwd: exampleRoot,
				env: { ...process.env, DATABASE_URL: databaseUrl, PORT: port },
				stdio: "ignore",
				detached: true,
			})
			const killTree = (signal: NodeJS.Signals) => {
				try {
					process.kill(-child.pid!, signal)
				} catch {
					/* already gone */
				}
			}
			try {
				const baseUrl = `http://127.0.0.1:${port}`
				const body = await waitForUsersJson(baseUrl)
				assert.ok(Array.isArray(body))
				assert.ok(body.length >= 2)
				const nestEmails = body.map(u => u.email).sort()
				assert.deepEqual(nestEmails.slice(0, 2), ["alice@example.com", "bob@example.com"])
			} finally {
				killTree("SIGTERM")
				await new Promise<void>((resolve, reject) => {
					const t = setTimeout(() => reject(new Error("nest child did not exit")), 10_000)
					child.once("exit", () => {
						clearTimeout(t)
						resolve()
					})
				}).catch(() => {
					killTree("SIGKILL")
				})
			}
		})
	},
)
