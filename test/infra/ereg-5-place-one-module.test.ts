import { describe, it } from "node:test"
import assert from "node:assert"
import { readdir, readFile } from "node:fs/promises"
import { join } from "node:path"

// Check EREG-5 (#362): the place of ERR-13 is formatted in one module, and no parser or lexer type counts positions.
// Written test-first by the #362 parent agent, not by the implementer (METHOD §6.5).
const src = join(process.cwd(), "src")

async function sourceFiles(): Promise<{ file: string; text: string }[]> {
	const entries = await readdir(src, { recursive: true, withFileTypes: true })
	const files = entries.filter(e => e.isFile() && e.name.endsWith(".ts")).map(e => join(e.parentPath, e.name))
	return Promise.all(files.map(async file => ({ file, text: await readFile(file, "utf-8") })))
}

describe("EREG-5: the error place is worked out in one module", () => {
	it("one module of src/ writes the `line <l>, col <c>` place", async () => {
		const writers = (await sourceFiles())
			.filter(({ text }) => /line \$\{[^}]*\}, col \$\{/.test(text))
			.map(({ file }) => file.slice(src.length + 1))
		assert.strictEqual(writers.length, 1, `place formatting found in: ${writers.join(", ")}`)
	})

	it("no lexer or parser type carries a numeric offset or a line counter", async () => {
		const offenders = (await sourceFiles())
			.filter(({ file }) => /[/\\](lexer|parser)[/\\]/.test(file))
			.filter(({ text }) => /\b(offset|line|column|col)\s*:\s*(number|\d|Inc<|\w+\["length"\])/i.test(text))
			.map(({ file }) => file.slice(src.length + 1))
		assert.deepStrictEqual(offenders, [], "a lexer or parser type counts positions (EREG-5: carry the suffix)")
	})
})
