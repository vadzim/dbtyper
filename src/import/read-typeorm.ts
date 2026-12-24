import { join } from "node:path"

import type { MigrationHistory } from "./import-types.ts"
import { byName, listFiles, placeholderNote, readSql } from "./read-common.ts"

/** The end of the string, comment or template literal that starts at `i`, else `i` (a `${…}` template is skipped whole). */
function skipJsNonCode(text: string, i: number): number {
	const c = text[i]
	const upTo = (end: number, length: number) => (end === -1 ? text.length : end + length)
	if (text.startsWith("//", i)) return upTo(text.indexOf("\n", i), 0)
	if (text.startsWith("/*", i)) return upTo(text.indexOf("*/", i + 2), 2)
	if (c !== '"' && c !== "'" && c !== "`") return i
	let j = i + 1
	let depth = 0
	while (j < text.length) {
		const d = text[j]!
		if (d === "\\") j += 2
		else if (depth === 0 && d === c) return j + 1
		else if (c === "`" && text.startsWith("${", j)) (depth++, (j += 2))
		else if (depth > 0 && d === "}") (depth--, j++)
		else j++
	}
	return j
}

/** The index of the bracket that closes the one at `open`, reading past strings and comments. */
function closing(text: string, open: number): number {
	let depth = 0
	for (let i = open; i < text.length;) {
		const end = skipJsNonCode(text, i)
		if (end > i) {
			i = end
			continue
		}
		if ("({[".includes(text[i]!)) depth++
		else if (")}]".includes(text[i]!) && --depth === 0) return i
		i++
	}
	return -1
}

/** The value of a JavaScript string literal or a template literal without `${…}`; undefined for anything else. */
function literalValue(literal: string): string | undefined {
	const q = literal[0]
	if ((q !== '"' && q !== "'" && q !== "`") || literal.at(-1) !== q || (q === "`" && /(^|[^\\])\$\{/.test(literal)))
		return undefined
	const raw = literal.slice(1, -1).replace(/\r\n?/g, "\n")
	const SIMPLE: Record<string, string> = { n: "\n", t: "\t", r: "\r", b: "\b", f: "\f", v: "\v", 0: "\0" }
	return raw.replace(/\\(u\{[0-9a-fA-F]+\}|u[0-9a-fA-F]{4}|x[0-9a-fA-F]{2}|\n|.)/g, (_, e: string) =>
		e === "\n"
			? ""
			: /^[ux]/.test(e) && e.length > 1
				? String.fromCodePoint(parseInt(e.replace(/^u\{?|^x|\}$/g, ""), 16))
				: (SIMPLE[e] ?? e),
	)
}

const lineAt = (text: string, i: number) => text.slice(0, i).split("\n").length

/**
 * IMP-19: the SQL of one TypeORM migration file, the literals passed to `<runner>.query(…)` in `up()`, in source order;
 * or the line of the first other use of the query runner (another method, a non-literal or a second argument, the
 * runner passed on), which may change the database in a way the file does not show. `down()` is never read (IMP-11).
 * Each literal is one statement TypeORM runs alone: they are joined by new lines, a `;` added where one is missing.
 */
export function typeormUp(text: string): { sql: string } | { line: number; what: string } | undefined {
	// `async up(queryRunner) {` or `up = async (queryRunner) => {`
	const up = /\bup\s*(?:=\s*(?:async\s*)?)?\(\s*([A-Za-z_$][\w$]*)?/.exec(text)
	if (up === null) return undefined
	const runner = up[1]
	if (runner === undefined) return { line: lineAt(text, up.index), what: "no query runner parameter" }
	const params = text.indexOf("(", up.index)
	const body = text.indexOf("{", closing(text, params))
	const end = closing(text, body)
	const statements: string[] = []
	const use = new RegExp(`(?<![\\w$.])${runner.replace(/\$/g, "\\$")}(?![\\w$])`, "y")
	for (let i = body + 1; i < end;) {
		const skipped = skipJsNonCode(text, i)
		if (skipped > i) {
			i = skipped
			continue
		}
		use.lastIndex = i
		if (!use.test(text)) {
			i++
			continue
		}
		const call = /^\s*\.\s*query\s*\(\s*/.exec(text.slice(use.lastIndex))
		const from = use.lastIndex + (call?.[0].length ?? 0)
		const literalEnd = call === null ? from : skipJsNonCode(text, from)
		const close = /^\s*\)/.exec(text.slice(literalEnd))
		const value = close === null ? undefined : literalValue(text.slice(from, literalEnd))
		if (value === undefined) {
			const what = /^\s*\.\s*([\w$]+)/.exec(text.slice(use.lastIndex))?.[1]
			return { line: lineAt(text, i), what: what === undefined ? runner : `${runner}.${what}(…)` }
		}
		// A `;` after a trailing line comment would be part of the comment: it goes on a line of its own then.
		const sql = value.trimEnd()
		statements.push(sql.endsWith(";") ? sql : /--[^\n]*$/.test(sql) ? `${sql}\n;` : `${sql};`)
		i = literalEnd + close![0].length
	}
	return { sql: statements.map(s => `${s}\n`).join("") }
}

/** IMP-19: a TypeORM migrations folder, `<timestamp>-<name>.ts` or `.js` in timestamp order. */
export async function readTypeorm(source: string): Promise<MigrationHistory> {
	const files = (await listFiles(source))
		.filter(f => /^\d+-.*\.[cm]?[jt]s$/.test(f) && !/\.d\.[cm]?ts$/.test(f))
		.sort((a, b) => Number(/^\d+/.exec(a)![0]) - Number(/^\d+/.exec(b)![0]) || byName(a, b))
	const migrations: MigrationHistory["migrations"] = []
	const notes: string[] = []
	for (const file of files) {
		const name = file.replace(/\.[cm]?[jt]s$/, "")
		const found = typeormUp(await readSql(join(source, file)))
		if (found === undefined || "line" in found) {
			notes.push(
				found === undefined
					? `${file}: no up() method: not converted`
					: `${file}:${found.line}: up() ${found.what === "no query runner parameter" ? "has" : "uses"} ${found.what}, not a literal query: not converted`,
			)
			continue
		}
		migrations.push({ name, file, sql: found.sql })
		notes.push(...placeholderNote(name, found.sql))
	}
	return { dialect: undefined, migrations, skipped: {}, notes }
}
