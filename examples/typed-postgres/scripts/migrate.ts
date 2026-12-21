import Postgrator from "postgrator"
import postgres from "postgres"
import { join } from "node:path"
import * as z from "zod"

const env = z.object({ DATABASE_URL: z.string().min(1) }).safeParse(process.env)
if (!env.success) {
	console.error("Set DATABASE_URL (see .env.example).")
	process.exit(1)
}
const databaseUrl = env.data.DATABASE_URL

const sql = postgres(databaseUrl, { max: 1 })
try {
	const here = import.meta.dirname
	const dbName = new URL(databaseUrl).pathname.replace(/^\//, "")
	const postgrator = new Postgrator({
		migrationPattern: join(here, "../migrations/*.do.*.js"),
		driver: "pg",
		database: dbName,
		execQuery: async query => {
			const rows = await sql.unsafe(query)
			return { rows: [...rows] as unknown[] }
		},
	})
	await postgrator.migrate()
	console.log("migrations applied OK")
} finally {
	await sql.end({ timeout: 5 })
}
