import assert from "node:assert/strict"
import { execSync } from "node:child_process"
import path from "node:path"
import { describe, it } from "node:test"
import postgres from "postgres"
import * as z from "zod"

import { createExampleApp } from "../src/sample-app.ts"

type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false
function assertType<_T extends true>() {}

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
const databaseUrl = externalUrl ?? env.DATABASE_URL ?? "postgresql://postgres:postgres@127.0.0.1:54333/dbtyper_example"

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

describe(
	"typed-postgres docker integration (reset → up → migrate → app → typed query)",
	{ skip: !runIntegration },
	() => {
		it("migrations, app.ts prints seeded users, compile-time query() returns same rows", async () => {
			compose("down -v --remove-orphans", "inherit")
			compose("up -d", "inherit")
			await waitForPostgresAcceptingConnections()

			execSync("node scripts/migrate.ts", {
				cwd: exampleRoot,
				stdio: "inherit",
				env: { ...process.env, DATABASE_URL: databaseUrl },
			})

			const appStdout = execSync("node src/app.ts", {
				cwd: exampleRoot,
				encoding: "utf8",
				env: { ...process.env, DATABASE_URL: databaseUrl },
			})
			assert.match(appStdout, /alice@example\.com/)
			assert.match(appStdout, /bob@example\.com/)

			const { app, sql } = await createExampleApp(databaseUrl)
			try {
				const rows = await app.query("select email, display_name from auth.users order by email;")
				assert.ok(Array.isArray(rows))
				assert.ok(rows.length >= 2)
				const emails = (rows as { email: string }[]).map(r => r.email).sort()
				assert.deepEqual(emails.slice(0, 2), ["alice@example.com", "bob@example.com"])
				// RUN-45: the untyped partitioned-table migration ran; its declared effect types `events`
				await app.query("insert into public.events (id, at) values (:id, :at)", {
					id: "1",
					at: new Date("2026-05-01T00:00:00Z"),
				})
				const events = await app.query("select id, at from events")
				assertType<Equal<typeof events, Array<{ id: string; at: Date }>>>()
				assert.equal(events.length, 1)
				assert.equal(events[0]?.id, "1")
				assert.ok(events[0]?.at instanceof Date)
			} finally {
				await sql.end({ timeout: 5 })
			}
		})
	},
)
