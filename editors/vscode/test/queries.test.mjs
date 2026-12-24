import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { createRequire } from "node:module"
import { join } from "node:path"
import { test } from "node:test"
import Parser from "web-tree-sitter"
import { root } from "./helpers.mjs"

// EDIT-9: the Neovim and Helix blocks of docs/editors.md, run on the grammar of tree-sitter-typescript.
const require = createRequire(import.meta.url)
const doc = readFileSync(join(root, "..", "..", "docs", "editors.md"), "utf8")
const section = name => doc.split(/^## /m).find(s => s.startsWith(name))
const blocks = text => [...text.matchAll(/```scm\n([\s\S]*?)```/g)].map(m => m[1])

const neovim = blocks(section("Neovim"))
const helixSection = section("Helix")
const helixHeads = [...helixSection.matchAll(/`runtime\/queries\/(\w+)\/injections\.scm`/g)].map(m => m[1])
const helix = blocks(helixSection)

// Cases: [source, SQL text of every capture in order]. Every EDIT-3 call and every /* sql */ literal, and nothing else.
const cases = [
	...["query", "queryUntyped", "stream", "streamUntyped", "apply", "applyUntyped"].flatMap(call => [
		[`db.${call}("select id from users")`, ["select id from users"]],
		[`db.${call}('select id from users')`, ["select id from users"]],
		[`db.${call}(\`select id from users\`)`, ["select id from users"]],
	]),
	[`migration("create table t (id int)")`, ["create table t (id int)"]],
	[`migration(\`create table t (id int)\`)`, ["create table t (id int)"]],
	[`db?.query(\n  "select 1")`, ["select 1"]],
	[`db.queryUntyped<Row>("select 1")`, ["select 1"]],
	[`this.db.stream("select 1", { id })`, ["select 1"]],
	[
		"db.query(`\n  select id\n  from users\n  where id = :id\n`, { id })",
		["\n  select id\n  from users\n  where id = :id\n"],
	],
	["db.query(`select ${col} from users`)", ["select ", " from users"]],
	['const q = /* sql */ "select 1"', ["select 1"]],
	["const q = /*sql*/ `select 1`", ["select 1"]],
	["const q = /* SQL */ 'select 1'", ["select 1"]],
	['fn.apply(thisArg, ["select"])', []],
	["db.query(sqlText)", []],
	['db.query2("select 1")', []],
	['remigration("select 1")', []],
	['db.migration("select 1")', []],
	['const q = /* sqlx */ "select 1"', []],
	['const q = "select 1"', []],
	['db.query(sqlText, "select 1")', []],
]

const languages = {}
async function load(name) {
	await Parser.init()
	languages[name] ??= await Parser.Language.load(require.resolve(`tree-sitter-wasms/out/tree-sitter-${name}.wasm`))
	return languages[name]
}

// Runs a query like an editor does: the built-in predicates (eq?, match?, any-of?) by web-tree-sitter, `#lua-match?` here.
function capturedSql(language, queryText, source) {
	const parser = new Parser()
	parser.setLanguage(language)
	const tree = parser.parse(source)
	const query = language.query(queryText)
	const out = []
	for (const match of query.matches(tree.rootNode)) {
		const lua = (query.predicates[match.pattern] ?? []).filter(p => p.operator === "lua-match?")
		const ok = lua.every(p => {
			const node = match.captures.find(c => c.name === p.operands[0].name).node
			const re = p.operands[1].value.replaceAll("%", "\\")
			return new RegExp(re).test(node.text)
		})
		if (!ok) continue
		for (const c of match.captures) if (c.name === "injection.content") out.push(c.node.text)
	}
	return out
}

const stripHead = block => block.replace(/^;;? (?:extends|inherits:.*)\n/, "")
const run = (name, block, strip) => async () => {
	for (const lang of ["typescript", "tsx"]) {
		const language = await load(lang)
		for (const [source, expected] of cases) {
			assert.deepEqual(
				capturedSql(language, strip ? stripHead(block) : block, source),
				expected,
				`${name} ${lang}: ${source}`,
			)
		}
	}
	const js = await load("javascript")
	for (const [source, expected] of cases.filter(([s]) => !s.includes("<Row>"))) {
		assert.deepEqual(capturedSql(js, stripHead(block), source), expected, `${name} javascript: ${source}`)
	}
}

test("EDIT-9: the Neovim block starts with ';; extends' and captures only the SQL of EDIT-3 and EDIT-4", async () => {
	assert.equal(neovim.length, 1)
	assert.ok(neovim[0].startsWith(";; extends\n"))
	await run("neovim", neovim[0], true)()
})

test("EDIT-9: four Helix blocks, each starts with Helix's own '; inherits:' line, no #lua-match?, same captures as Neovim", async () => {
	assert.deepEqual(helixHeads, ["typescript", "tsx", "javascript", "jsx"])
	const heads = [
		"; inherits: _typescript,ecma",
		"; inherits: _jsx,_typescript,ecma",
		"; inherits: _javascript,ecma",
		"; inherits: _jsx,_javascript,ecma",
	]
	assert.equal(helix.length, 4)
	helix.forEach((block, i) => {
		assert.equal(block.split("\n")[0], heads[i])
		assert.ok(!block.includes("lua-match?"))
		assert.equal(stripHead(block), stripHead(helix[0]))
	})
	await run("helix", helix[0], true)()
	// The patterns are the same as Neovim's except the one predicate Helix cannot compile.
	assert.equal(
		stripHead(neovim[0])
			.replace(/#lua-match\? @_comment "[^"]*"/, "")
			.replace(/#match\? @_comment "[^"]*"/, ""),
		stripHead(helix[0]).replace(/#match\? @_comment "[^"]*"/, ""),
	)
})

test("EDIT-9: the Zed section names only /* sql */, the JetBrains section shows language=PostgreSQL and the data-source caveat", () => {
	const zed = section("Zed")
	assert.ok((zed.includes("/* sql */") && zed.includes("zed#65382")) || zed.includes("issues/65382"))
	assert.ok(!zed.includes("injections.scm"))
	const jb = section("JetBrains")
	assert.ok(jb.includes("// language=PostgreSQL") && jb.includes("// language=SQLite") && jb.includes("data source"))
	for (const name of ["VS Code", "Neovim", "Helix", "Zed", "JetBrains"]) assert.ok(section(name), name)
})

test("EDIT-10: the error section shows the TS2345 text, names noErrorTruncation and TS2589, links ERROR_CODES.md", () => {
	const s = section("Reading a dbtyper error in the editor")
	assert.ok(
		s.includes("TS2345") && s.includes("noErrorTruncation") && s.includes("TS2589") && s.includes("ERROR_CODES.md"),
	)
	assert.ok(s.includes("// @ts-expect-error dbtyper:2300"))
	assert.deepEqual([...new Set(s.match(/dbtyper:\d{4}/g))], ["dbtyper:2300"]) // only the example
	assert.ok(doc.indexOf("need no editor setup") < doc.indexOf("## VS Code"))
})
