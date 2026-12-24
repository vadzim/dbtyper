// IMP-Q8 (C), a unit test beside the Check tests: the first import writes options.ts as `export const chainOptions = {} as const`,
// and a second import leaves an edited one as it is.
import assert from "node:assert/strict"
import { readFile, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { after, before, describe, it } from "node:test"

import { importMigrations } from "../../src/import/index.ts"
import { scratchProject, writeSource } from "./import-test-utils.ts"

let project: Awaited<ReturnType<typeof scratchProject>>
before(async () => {
	project = await scratchProject()
})
after(async () => {
	await project?.dispose()
})

describe("options.ts of an import", () => {
	it("is written once as an empty chainOptions and never rewritten", async () => {
		const source = await writeSource({ "1_x.up.sql": "create table t (id integer primary key);\n" })
		const out = join(project.dir, "out-options")
		await importMigrations({ format: "sql", source, out, dialect: "postgres" })
		assert.equal(await readFile(join(out, "options.ts"), "utf8"), "export const chainOptions = {} as const\n")
		const edited = 'export const chainOptions = { defaultSchema: "public" } as const\n'
		await writeFile(join(out, "options.ts"), edited)
		await importMigrations({ format: "sql", source, out, dialect: "postgres" })
		assert.equal(await readFile(join(out, "options.ts"), "utf8"), edited)
	})
})
