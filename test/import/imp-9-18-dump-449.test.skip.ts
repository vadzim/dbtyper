// Checks IMP-9 and IMP-18 over the dump fixtures (dump format IMP-13, typeorm IMP-19: #449), split from imp-7-8-9-18-chain.
// Skipped until #449 is implemented: rename to imp-9-18-dump-449.test.ts.
import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { join } from "node:path"
import { after, before, describe, it } from "node:test"

import { importMigrations } from "../../src/import/index.ts"
import { fixture, moduleFiles, scratchProject, sh } from "./import-test-utils.skip.ts"

const dumpFixtures = ["dump-postgres", "dump-sqlite"] as const
const dialectOf = (name: string) => (name.endsWith("sqlite") ? "sqlite" : "postgres")

let project: Awaited<ReturnType<typeof scratchProject>>
before(async () => {
	project = await scratchProject()
})
after(async () => {
	await project?.dispose()
})
async function importFixture(name: string) {
	const out = join(project.dir, `out-${name}`)
	const report = await importMigrations({
		format: "dump",
		source: join(fixture(name), "schema.sql"),
		out,
		dialect: dialectOf(name),
	} as never)
	return { out, report }
}

describe("IMP-9 the output type-checks (dump, #449)", () => {
	for (const name of dumpFixtures) {
		it(`Check IMP-9: tsc --noEmit over the output of ${name} -> no error`, async () => {
			const { out } = await importFixture(name)
			const r = await sh(
				project.dir,
				`npx tsc --noEmit -p . && npx tsc --noEmit --ignoreConfig --strict --module nodenext --skipLibCheck --allowImportingTsExtensions --allowJs ${join(out, "index.ts")}`,
			)
			assert.equal(r.code, 0, r.stdout)
		})
	}
})

describe("IMP-18 no silent untyped step (dump, #449)", () => {
	for (const name of dumpFixtures) {
		it(`Check IMP-18: in the output of ${name}, the number of applyUntyped steps and \`// left out\` comments equals the counts in the report`, async () => {
			const { out, report } = await importFixture(name)
			const chain = await readFile(join(out, "index.ts"), "utf8")
			const untyped = chain.split("\n").filter(l => l.includes(".applyUntyped(")).length
			let leftOut = 0
			for (const f of await moduleFiles(out))
				leftOut += (await readFile(join(out, f), "utf8"))
					.split("\n")
					.filter(l => l.startsWith("// left out:")).length
			assert.equal(untyped, report.counts.untyped)
			assert.equal(leftOut, report.counts.leftOut)
		})
	}
})
