// `npm run docs:check-budget` (LIM-19, #447): the figures README.md publishes under `<!-- LIM-19 -->` are the budget
// constants of test/bench/typecheck-budget.ts, instantiations and milliseconds.
import { readFile } from "node:fs/promises"
import { join } from "node:path"
import { BUDGET } from "../test/bench/typecheck-budget.ts"

const readme = await readFile(join(import.meta.dirname, "..", "README.md"), "utf8")
const section = readme.split("<!-- LIM-19 -->")[1]?.split(/\n## /)[0] ?? ""
const expected = [
	["typical query", BUDGET.typicalQuery],
	["large schema", BUDGET.largeSchema],
	["1,000-token statement", BUDGET.longStatement],
] as const
const failures: string[] = []
for (const [label, { instantiations, ms }] of expected) {
	const row = section.split("\n").find(line => line.startsWith("|") && line.toLowerCase().includes(label))
	const want = `${instantiations.toLocaleString("en-US")} | ${ms.toLocaleString("en-US")} ms`
	if (!row?.replace(/\s+/g, " ").includes(want))
		failures.push(`README.md: the "${label}" row does not state "${want}"`)
}
if (!section.includes("CI fails a change")) failures.push('README.md: the section lacks "CI fails a change"')
for (const failure of failures) console.error(`docs:check-budget (LIM-19): ${failure}`)
process.exit(failures.length === 0 ? 0 : 1)
