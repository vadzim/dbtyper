// Check IMP-16 of #449 (spec verification/migration-import.md). Skipped until the README's import section is written:
// rename to imp-16-readme-449.test.ts.
import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { join } from "node:path"
import { describe, it } from "node:test"

import { repoRoot } from "./import-test-utils.ts"

describe("IMP-16 the README's import section", () => {
	it("Check IMP-16: the README's import section has a command for each tool listed in IMP-16", async () => {
		const readme = await readFile(join(repoRoot, "README.md"), "utf8")
		const start = readme.search(/^#+ .*import/im)
		assert.ok(start >= 0, "an import section")
		const section = readme.slice(start).split(/^## /m)[0]!
		// the tool, and the command that turns its history into what the import reads (sql format or dump format)
		const commands: Record<string, RegExp> = {
			Django: /sqlmigrate/,
			Alembic: /upgrade[^\n]*--sql/,
			Liquibase: /update-sql/,
			"node-pg-migrate": /up[^\n]*--dry-run/,
			Knex: /dump/i,
			Sequelize: /dump/i,
			Kysely: /dump/i,
			Rails: /dump/i,
		}
		for (const [tool, command] of Object.entries(commands)) {
			assert.ok(section.includes(tool), `names ${tool}`)
			assert.match(section, command, `${tool}: its command`)
		}
		assert.match(section, /dbtyper import (sql|dump)/)
	})
})
