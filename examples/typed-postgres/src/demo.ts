import * as z from "zod"
import { createExampleApp } from "./sample-app.ts"

const env = z.object({ DATABASE_URL: z.string().min(1) }).safeParse(process.env)
if (!env.success) {
	console.error("Set DATABASE_URL to run the demo (see .env.example).")
	process.exit(1)
}
const url = env.data.DATABASE_URL

const { app, sql } = await createExampleApp(url)

try {
	const rows = await app.query(
		"select email, display_name, login_count, created_at from auth.users order by email asc;",
	)
	console.log("typed rows:", rows)
	for await (const row of await app.stream("select email from auth.users limit 5;")) {
		console.log("stream row:", row)
	}
} finally {
	await sql.end({ timeout: 5 })
}
