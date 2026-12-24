import assert from "node:assert/strict"
import { test } from "node:test"

import { parseTscOutput } from "../../src/import/typecheck.ts"

test("the dbtyper error is read from the last part of a TS2769 message chain (ERR-32)", () => {
	const out = [
		"0001.ts(3,10): error TS2769: No overload matches this call.",
		"  Overload 1 of 2, '(sql: string): X', gave the following error.",
		"    Argument of type '\"create table t\"' is not assignable to parameter of type '\"error [dbtyper:3203]: Table does not exist (line 1, col 2): t\"'.",
		"other.ts(1,1): error TS2345: Argument of type 'x' is not assignable to parameter of type 'y'.",
	].join("\n")
	const d = parseTscOutput(out)
	assert.equal(d.length, 2)
	assert.match(d[0]!.text, /^dbtyper:3203 Table does not exist/)
	assert.equal(d[1]!.text.startsWith("tsc TS2345"), true)
})
