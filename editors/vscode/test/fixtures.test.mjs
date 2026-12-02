import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { createRequire } from "node:module"
import { join } from "node:path"
import { test } from "node:test"
import { root, tmGrammars } from "./helpers.mjs"

// EDIT-3, EDIT-4, EDIT-5, EDIT-7: fixture files with scope assertions, run by vscode-tmgrammar-test
// over the real TypeScript, TSX and JavaScript grammars with the extension's injection grammar.
test("grammar fixtures (EDIT-3, EDIT-4, EDIT-5, EDIT-7)", () => {
	const require = createRequire(import.meta.url)
	const bin = require.resolve("vscode-tmgrammar-test/dist/unit.js")
	const grammars = ["typescript", "tsx", "javascript", "jsx"].flatMap(n => ["-g", join(tmGrammars, `${n}.json`)])
	const run = spawnSync(process.execPath, [bin, ...grammars, "test/fixtures/*.{ts,tsx,js,jsx}"], {
		cwd: root,
		encoding: "utf8",
	})
	assert.equal(run.status, 0, run.stdout + run.stderr)
})
