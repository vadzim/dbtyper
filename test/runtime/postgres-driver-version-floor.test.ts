import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { join } from "node:path"
import { describe, it } from "node:test"
import * as z from "zod"

const pkg = z
	.object({ peerDependencies: z.record(z.string(), z.string()), devDependencies: z.record(z.string(), z.string()) })
	.parse(JSON.parse(await readFile(join(import.meta.dirname, "..", "..", "package.json"), "utf8")))
const installed = z
	.object({ name: z.string(), version: z.string() })
	.parse(
		JSON.parse(
			await readFile(join(import.meta.dirname, "..", "..", "node_modules", "postgres", "package.json"), "utf8"),
		),
	)

describe("supported PostgreSQL driver", () => {
	it("PGT-1: the `postgres` (porsager) package, peer range ^3.4 || ^4", () => {
		assert.equal(pkg.peerDependencies.postgres, "^3.4.0 || ^4.0.0")
		assert.equal(installed.name, "postgres")
		const [major, minor] = installed.version.split(".").map(Number)
		// CI runs the runtime tests against both majors (#141): 3 from ^3.4, 4 from any 4.x.
		assert.ok(
			major === 4 || (major === 3 && (minor ?? 0) >= 4),
			`installed postgres ${installed.version} is outside ^3.4 || ^4`,
		)
		assert.match(pkg.devDependencies.postgres ?? "", /^\^3\.4\./)
	})
})
