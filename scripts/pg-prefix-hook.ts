// Preloaded (`node --import`, through NODE_OPTIONS so that the child processes of test-real-postgres.ts get it too)
// by the real-postgres job of the gate (#420): when DBTYPER_PG_PREFIX names a folder holding its own
// `node_modules/postgres`, the bare specifier `postgres` resolves from that folder, so the job can test postgres 3 and
// 4 without ever changing the repository's node_modules. Without the variable the hook does nothing.
import { registerHooks } from "node:module"
import { pathToFileURL } from "node:url"

const prefix = process.env["DBTYPER_PG_PREFIX"]
if (prefix) {
	// A parent inside the prefix makes the ordinary node_modules lookup start there.
	const parentURL = pathToFileURL(`${prefix}/index.js`).href
	registerHooks({
		resolve: (specifier, context, nextResolve) =>
			specifier === "postgres" || specifier.startsWith("postgres/")
				? nextResolve(specifier, { ...context, parentURL })
				: nextResolve(specifier, context),
	})
}
