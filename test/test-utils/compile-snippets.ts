// Compiles TypeScript snippets with the repository's own tsconfig and the TypeScript 7 API (`@typescript/native`,
// `tsc --lsp`'s API process), the way `tsc --noEmit` would, and reports diagnostics with their exact range and the
// printed type of chosen variables. Used by the Checks that are about what the user sees in the editor (UX-5, UX-6,
// UX-8, UX-10) and by the cost test of EDIT-12.
import { spawnSync } from "node:child_process"
import { mkdir, rm, writeFile } from "node:fs/promises"
import path from "node:path"
import { API, type Diagnostic } from "@typescript/native/unstable/sync"
import { isIdentifier, isVariableDeclaration } from "@typescript/native/unstable/ast/is"
import type { Node } from "@typescript/native/unstable/ast"

const root = path.resolve(import.meta.dirname, "../..")
/** NodeBuilderFlags.NoTruncation: the whole type, not `...`. */
const NO_TRUNCATION = 1

export type SnippetDiagnostic = { line: number; start: number; length: number; text: string; message: string }
export type SnippetResult = { diagnostics: SnippetDiagnostic[]; types: Record<string, string> }

/** A diagnostic's message and its chain, one line each, indented by depth (`flattenDiagnosticMessageText` of the JS API). */
const flatten = (d: Diagnostic, depth = 0): string[] => [
	`${"  ".repeat(depth)}${d.text}`,
	...(d.messageChain ?? []).flatMap(c => flatten(c, depth + 1)),
]

/**
 * Writes the snippets as `<dir>/<name>.ts` of a folder three levels below the repository root (so the `../../../src/...` imports
 * of {@link header} work) with a tsconfig that extends the repository's, and removes the folder afterwards.
 */
async function withProject<T>(snippets: Record<string, string>, use: (dir: string) => T | Promise<T>): Promise<T> {
	const dir = path.join(root, "test/runtime", `virtual-${process.pid}`)
	await rm(dir, { recursive: true, force: true })
	await mkdir(dir, { recursive: true })
	try {
		for (const [name, text] of Object.entries(snippets)) await writeFile(path.join(dir, `${name}.ts`), text)
		await writeFile(
			path.join(dir, "tsconfig.json"),
			JSON.stringify({
				extends: "../../../tsconfig.json",
				include: [],
				files: Object.keys(snippets).map(name => `${name}.ts`),
			}),
		)
		return await use(dir)
	} finally {
		await rm(dir, { recursive: true, force: true })
	}
}

export async function compileSnippets(snippets: Record<string, string>): Promise<Record<string, SnippetResult>> {
	return withProject(snippets, dir => {
		const api = new API({ cwd: root })
		try {
			const config = path.join(dir, "tsconfig.json")
			const project = api.updateSnapshot({ openProject: config }).getProject(config)
			if (!project) throw new Error("compileSnippets: the project did not open")
			const out: Record<string, SnippetResult> = {}
			for (const [name, text] of Object.entries(snippets)) {
				const file = path.join(dir, `${name}.ts`)
				const lineOf = (start: number) => text.slice(0, start).split("\n").length
				const diagnostics = project.program.getSemanticDiagnostics(file).map(d => ({
					line: lineOf(d.pos),
					start: d.pos,
					length: d.end - d.pos,
					text: text.slice(d.pos, d.end),
					message: flatten(d).join("\n"),
				}))
				const types: Record<string, string> = {}
				const visit = (node: Node): undefined => {
					if (isVariableDeclaration(node) && isIdentifier(node.name)) {
						const type = project.checker.getTypeAtLocation(node.name)
						if (type) types[node.name.text] = project.checker.typeToString(type, undefined, NO_TRUNCATION)
					}
					node.forEachChild(visit)
					return undefined
				}
				project.program.getSourceFile(file)?.forEachChild(visit)
				out[name] = { diagnostics, types }
			}
			return out
		} finally {
			api.close()
		}
	})
}

export const header = `import { sqlMigrations } from "../../../src/core/sql-database.ts"
import { mockDriver } from "../../test-utils/test-databases.ts"
`

/** The `Instantiations:` line of `tsc --extendedDiagnostics` for the snippets (single-threaded: the count is stable; a snippet may have type errors). */
async function instantiations(snippets: Record<string, string>): Promise<number> {
	return withProject(snippets, dir => {
		const run = spawnSync(
			path.join(root, "node_modules/.bin/tsc"),
			["--singleThreaded", "--noEmit", "--extendedDiagnostics", "-p", path.join(dir, "tsconfig.json")],
			{ encoding: "utf8", maxBuffer: 1 << 26 },
		)
		const found = /^Instantiations:\s+(\d+)/m.exec(run.stdout)
		if (!found) throw new Error(`tsc failed on the snippets:\n${run.stdout}\n${run.stderr}`)
		return Number(found[1])
	})
}

/**
 * EDIT-12: what the last line of `source` costs the compiler. TypeScript 7's API has no instantiation counter, so the
 * count is the `tsc --extendedDiagnostics` instantiations of `source` minus those of `source` without its last line;
 * the `|` marks where a completion request would sit and is dropped. What the editor does for the request itself is
 * budgeted by `npm run bench:editor:check -- --completion` (SQL completion warm, EDIT-12).
 */
export async function completionCost(source: string): Promise<number> {
	if (!source.includes("|")) throw new Error("completionCost: no | in the source")
	const lines = source.replace("|", "").trimEnd().split("\n")
	const [whole, without] = [lines.join("\n"), lines.slice(0, -1).join("\n")]
	return (await instantiations({ completion: `${whole}\n` })) - (await instantiations({ completion: `${without}\n` }))
}
