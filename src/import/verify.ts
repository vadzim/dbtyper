/** IMP-9: the chain as written type-checks; the one repair a mismatch between the probe and the chain may need. */
import { writeFile } from "node:fs/promises"
import { join } from "node:path"

import { ImportError, type ImportDialect } from "./import-types.ts"
import { moduleName, OPTIONS_FILE, renderChain, renderModule, type PlannedMigration } from "./render.ts"
import { describe, typecheckDir } from "./typecheck.ts"

/** The module file names and the text of every output file (the modules and `index.ts`), in chain order. */
function renderOutput(dialect: ImportDialect, planned: PlannedMigration[], edited: Map<string, string>) {
	const files = planned.map((m, i) => moduleName(i, m.source.name))
	const texts = new Map([
		...planned.map((m, i) => [files[i]!, renderModule(m)] as const),
		[
			"index.ts",
			renderChain(
				dialect,
				planned,
				files,
				new Set([...edited].filter(([, text]) => !/^export const effect\b/m.test(text)).map(([name]) => name)),
			),
		],
	])
	return { files, texts }
}

/** The step lines of the generated `index.ts` (`\tconst s<N> = …`) mapped to 0-based migration indexes. */
function stepLines(chain: string): Map<number, number> {
	const lines = new Map<number, number>()
	chain.split("\n").forEach((text, i) => {
		const n = /^\tconst s(\d+) = /.exec(text)?.[1]
		if (n !== undefined) lines.set(i + 1, Number(n) - 1)
	})
	return lines
}

/**
 * Writes the output into `dir` and type-checks it. A migration that types statement by statement but not as a whole
 * becomes an untyped step too (one pass, not a loop); any other error is an ImportError. Returns the final output
 * (the tool's own text of every file, edited modules included).
 */
export async function verifyChain(
	dir: string,
	dialect: ImportDialect,
	planned: PlannedMigration[],
	options: string,
	edited: Map<string, string>,
) {
	await writeFile(join(dir, OPTIONS_FILE), options)
	for (let round = 0; ; round++) {
		const output = renderOutput(dialect, planned, edited)
		// IMP-10: the chain is checked with the modules the user edited as they are.
		for (const [name, text] of output.texts) await writeFile(join(dir, name), edited.get(name) ?? text)
		const errors = await typecheckDir(dir)
		if (errors.length === 0) return output
		const lines = stepLines(output.texts.get("index.ts")!)
		const bad = errors.filter(
			d => d.file !== "index.ts" || !lines.has(d.line) || planned[lines.get(d.line)!]!.untyped,
		)
		if (round > 0 || bad.length > 0) {
			throw new ImportError(`the imported chain does not type-check:\n${describe(bad.length > 0 ? bad : errors)}`)
		}
		for (const d of errors) planned[lines.get(d.line)!]!.untyped = true
	}
}
