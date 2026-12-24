// Checks DOC-29 (README.md and docs/QUICK-START.md install sections name the `prepare` cache line) and EDIT-10 (the section
// "Reading a dbtyper error in the editor" of docs/editors.md, changed for TS2769) of #457; spec verification/docs.md and
// editor.md at b5ea784. Fast tier: reads the pages only. Skipped until #457 is implemented: rename to doc-29-edit-10-docs.test.ts.
import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { join } from "node:path"
import { describe, it } from "node:test"

const repoRoot = join(import.meta.dirname, "../..")
const page = (path: string) => readFile(join(repoRoot, path), "utf8")

/** The `#`-heading sections of a page: heading text and body up to the next heading of the same or a higher level. */
function sections(text: string): { heading: string; body: string }[] {
	const lines = text.split("\n")
	const out: { heading: string; body: string }[] = []
	let fenced = false
	lines.forEach((line, i) => {
		if (line.startsWith("```")) fenced = !fenced
		const m = !fenced ? /^(#+) (.*)$/.exec(line) : null
		if (!m) return
		const level = m[1]!.length
		let end = lines.length
		let f = false
		for (let j = i + 1; j < lines.length; j++) {
			if (lines[j]!.startsWith("```")) f = !f
			if (!f && /^#+ /.test(lines[j]!) && lines[j]!.match(/^#+/)![0].length <= level) {
				end = j
				break
			}
		}
		out.push({ heading: m[2]!, body: lines.slice(i + 1, end).join("\n") })
	})
	return out
}

const PREPARE = '"prepare": "dbtyper cache"'

describe("DOC-29 the install sections show the prepare line", () => {
	for (const path of ["README.md", "docs/QUICK-START.md"])
		it(`Check DOC-29: ${path} has ${PREPARE} in a package.json snippet, and the text next to it names the faster hover, the refill after npm ci, that the cache is not committed, and that dbtyper works without it`, async () => {
			const text = await page(path)
			const holding = sections(text).filter(s => s.body.includes(PREPARE))
			assert.ok(holding.length > 0, `${path} shows ${PREPARE}`)
			const install = holding.find(s => /install|quick start|setup/i.test(s.heading)) ?? holding[0]!
			const snippet = /```(?:json|jsonc|json5)?\n[^`]*"prepare": "dbtyper cache"[^`]*```/.exec(install.body)
			assert.ok(snippet, `${PREPARE} is inside a code block of the section "${install.heading}"`)
			assert.match(snippet[0], /"scripts"/, "in a package.json snippet")
			const prose = install.body.replace(/```[\s\S]*?```/g, "")
			assert.match(prose, /hover/i, "names the faster hover")
			assert.match(prose, /faster|fast|speed|quick/i)
			assert.match(prose, /npm ci/, "names the refill after npm ci")
			assert.match(prose, /commit/i, "says the cache is not committed")
			assert.match(prose, /without it|works without|still works|optional/i, "says dbtyper works without it")
		})
})

describe("EDIT-10 Reading a dbtyper error in the editor", () => {
	it("Check EDIT-10: the section shows a real TS2345 text from a type-checked example with `// @ts-expect-error dbtyper:2300`, names noErrorTruncation, TS2589 and (ERR-32) TS2769, links docs/ERROR_CODES.md, and lists no error codes beyond the example", async () => {
		const section = sections(await page("docs/editors.md")).find(
			s => s.heading === "Reading a dbtyper error in the editor",
		)
		assert.ok(section, "the section exists")
		const body = section.body
		assert.match(
			body,
			/```ts\n\/\/ @ts-expect-error dbtyper:2300\n[\s\S]*?```/,
			"the example is a type-checked ts block",
		)
		assert.match(
			body,
			/error TS2345: Argument of type '"[^"]*"' is not assignable to parameter of type '"error \[dbtyper:2300\]: [^"]*"'/,
		)
		assert.match(body, /noErrorTruncation/)
		assert.match(body, /TS2589/)
		assert.match(body, /TS2769[\s\S]*apply|apply[\s\S]*TS2769/, "names TS2769 on a migration's apply line (ERR-32)")
		assert.match(body, /\]\(ERROR_CODES\.md\)|\]\(\.\/ERROR_CODES\.md\)|docs\/ERROR_CODES\.md/)
		// grep -cE 'dbtyper:[0-9]{4}' counts lines: only the example's two lines (the comment and the printed error)
		const lines = body.split("\n").filter(l => /dbtyper:[0-9]{4}/.test(l))
		const example = body
			.split("\n")
			.filter(l => /\/\/ @ts-expect-error dbtyper:2300|^error TS2345:.*dbtyper:2300/.test(l))
		assert.deepEqual(lines, example)
	})
})
