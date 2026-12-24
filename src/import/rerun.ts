/**
 * IMP-10: the re-run. A module's first line holds the sha256 of the rest of the file as the tool wrote it, so a module
 * the user edited is known (and never touched); files are written only when their text changes, so an unchanged source
 * changes no file; `--check` compares the same way and writes nothing.
 */
import { createHash } from "node:crypto"
import { readdir, readFile, rm, writeFile } from "node:fs/promises"
import { join } from "node:path"

import { ImportError } from "./import-types.ts"
import { exists } from "./read-common.ts"

const HASH = /; sha256:([0-9a-f]{64})\.\n/
const sha256 = (text: string) => createHash("sha256").update(text).digest("hex")

/** `header` (a one-line comment that ends in `.`) with the hash of `rest` before its final `.`. */
export function hashedModule(header: string, rest: string): string {
	return `${header.replace(/\.$/, "")}; sha256:${sha256(rest)}.\n${rest}`
}

/** True when the module is as the tool wrote it: the hash in its first line matches the rest of the file. */
function asWritten(text: string): boolean {
	const nl = text.indexOf("\n")
	const hash = HASH.exec(text.slice(0, nl + 1))?.[1]
	return hash !== undefined && hash === sha256(text.slice(nl + 1))
}

/** The SQL of a module's `generateSql()` template literal (render.ts escapes `\`, a backtick, `${` and CR). */
function moduleSql(text: string): string | undefined {
	const literal = /^export const generateSql = \(\) => migration\(`((?:[^`\\]|\\[^])*)`\)/m.exec(text)?.[1]
	return literal?.replace(/\\([^])/g, (_, c: string) => (c === "r" ? "\r" : c))
}

const MODULE_FILE = /^\d{4}\.do\.[a-z0-9_]+\.js$/

/** The output files already in `out` that the user edited, by name (their text is kept, IMP-10). */
export async function editedModules(out: string): Promise<Map<string, string>> {
	const edited = new Map<string, string>()
	if (!(await exists(out))) return edited
	for (const name of (await readdir(out)).filter(f => MODULE_FILE.test(f))) {
		const text = await readFile(join(out, name), "utf-8")
		if (!asWritten(text)) edited.set(name, text)
	}
	return edited
}

/**
 * Brings `out` to `texts` (file name → text): writes the files whose text differs and deletes the modules the tool
 * wrote that the chain no longer has; edited modules stay. With `check`, writes nothing and throws the IMP-10 error
 * naming each file that would change, each edited module whose SQL is not its source's, when there is any.
 */
export async function syncOutput(
	out: string,
	texts: Map<string, string>,
	edited: Map<string, string>,
	sources: Map<string, string>,
	check: boolean,
): Promise<void> {
	const changes: string[] = []
	for (const [name, text] of texts) {
		if (edited.has(name)) {
			if (moduleSql(edited.get(name)!) !== sources.get(name))
				changes.push(`${name}: edited, its SQL differs from its source`)
			continue
		}
		const old = await readFile(join(out, name), "utf-8").catch(() => undefined)
		if (old === text) continue
		changes.push(`${name}: ${old === undefined ? "missing" : "would change"}`)
		if (!check) await writeFile(join(out, name), text)
	}
	const present = (await exists(out)) ? await readdir(out) : []
	for (const name of present.filter(f => MODULE_FILE.test(f) && !texts.has(f) && !edited.has(f))) {
		changes.push(`${name}: no longer in the chain`)
		if (!check) await rm(join(out, name))
	}
	if (check && changes.length > 0) throw new ImportError(`--check: the import is out of date:\n${changes.join("\n")}`)
}
