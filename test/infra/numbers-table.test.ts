import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { join } from "node:path"
import { test } from "node:test"
import type { NumbersTable } from "../../src/core/numbers-table.ts"

/**
 * #267, TLVL-4: `NumbersTable` is the tuple 0..199 written out by hand (it was counted by a recursive type, which cost
 * every program about 22,000 instantiations). A wrong or missing number would shift every `Inc` / `Dec`, so the rows
 * are checked against a count, and the type against its length and both ends.
 */
const length: NumbersTable["length"] = 200
const first: NumbersTable[0] = 0
const last: NumbersTable[199] = 199
// @ts-expect-error TLVL-4: the tuple ends at 199
type _Past = NumbersTable[200]

test("#267, TLVL-4: the numbers table is 0..199 in order", async () => {
	const text = await readFile(join(import.meta.dirname, "../../src/core/numbers-table.ts"), "utf8")
	const body = text.slice(text.indexOf("= [") + 3, text.lastIndexOf("]"))
	const numbers = body
		.split(",")
		.map(part => part.trim())
		.filter(part => part !== "")
		.map(Number)
	assert.deepEqual(
		numbers,
		Array.from({ length }, (_, i) => i),
	)
	assert.deepEqual([numbers[first], numbers[last]], [0, 199])
})
