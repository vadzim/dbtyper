import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { join } from "node:path"
import { test } from "node:test"

/**
 * #387, ERR-15: `AstralTable` (src/core/astral-table.ts) is written out by a script, not counted by a type; a missing
 * or extra character would give a wrong column for it on TypeScript 7, so the rows are checked against the range.
 */
test("#387, ERR-15: the astral table is U+1F000..U+1FAFF in order, 64 a row", async () => {
	const text = await readFile(join(import.meta.dirname, "../../src/core/astral-table.ts"), "utf8")
	const body = text.slice(text.indexOf("= `\n") + 4, text.lastIndexOf("\n`"))
	const rows = body.split("\n")
	const expected = Array.from({ length: 0x1fb00 - 0x1f000 }, (_, i) => String.fromCodePoint(0x1f000 + i)).join("")
	assert.equal(rows.join(""), expected)
	assert.ok(rows.slice(0, -1).every(row => [...row].length === 64))
})
