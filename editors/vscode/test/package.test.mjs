import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { test } from "node:test"
import { buildGrammar } from "../scripts/grammar.mjs"
import { pkg, root } from "./helpers.mjs"

test("EDIT-1: the extension only contributes one injection grammar", () => {
	assert.equal(pkg.main, undefined)
	assert.equal(pkg.browser, undefined)
	assert.deepEqual(Object.keys(pkg.contributes), ["grammars"])
	assert.equal(pkg.contributes.grammars.length, 1)
	assert.deepEqual(pkg.contributes.grammars[0].injectTo, ["source.ts", "source.tsx", "source.js", "source.js.jsx"])
	for (const field of ["typescriptServerPlugins", "commands", "configuration", "themes", "configurationDefaults"]) {
		assert.equal(pkg.contributes[field], undefined, field)
	}
})

test("EDIT-2: license MIT; one .vsix is packed, then published to the Marketplace and Open VSX, by hand only", () => {
	// EDIT-2 says MIT; the license holder and text are #450 (owner), so the field follows the root package.json for now (SPEC-Q EDIT-2)
	assert.equal(pkg.license, JSON.parse(readFileSync(join(root, "..", "..", "package.json"), "utf8")).license)
	assert.equal(pkg.private, undefined) // vsce refuses a private package
	const flow = readFileSync(join(root, "..", "..", ".github", "workflows", "release-vscode.yml"), "utf8")
	assert.match(flow, /^on:\n\s+workflow_dispatch:\s*$/m)
	assert.equal(flow.match(/^\s+(push|pull_request|release|schedule):/m), null)
	assert.equal([...flow.matchAll(/vsce@\d+ package/g)].length, 1)
	assert.match(flow, /vsce@\d+ publish --packagePath dbtyper-sql\.vsix/)
	assert.match(flow, /ovsx@\S+ publish dbtyper-sql\.vsix/)
	assert.match(readFileSync(join(root, "THIRD_PARTY_NOTICES.md"), "utf8"), /Copyright \(c\) 2026 İsmail Karslı/) // TypeSQL's notice (EDIT-Q1)
})

test("the checked-in grammar is what scripts/grammar.mjs builds (npm run build-grammar)", () => {
	const file = JSON.parse(readFileSync(join(root, "syntaxes", "dbtyper-sql.tmLanguage.json"), "utf8"))
	assert.deepEqual(file, JSON.parse(JSON.stringify(buildGrammar())))
})
