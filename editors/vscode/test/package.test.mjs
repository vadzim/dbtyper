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

test("EDIT-2: license MIT; the package is not published from here (held, spec PR #38)", () => {
	assert.equal(pkg.license, "MIT")
	assert.equal(pkg.private, true)
	assert.equal(pkg.scripts.publish, undefined)
})

test("the checked-in grammar is what scripts/grammar.mjs builds (npm run build-grammar)", () => {
	const file = JSON.parse(readFileSync(join(root, "syntaxes", "dbtyper-sql.tmLanguage.json"), "utf8"))
	assert.deepEqual(file, JSON.parse(JSON.stringify(buildGrammar())))
})
