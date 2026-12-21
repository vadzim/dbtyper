// docs:check (DOC-18, DOC-19): the links and anchors of the user pages resolve, and the TypeScript blocks of the user pages
// type-check against the built package (run `npm run build` first). A block that cannot compile on its own carries
// `<!-- not-checked: <reason> -->` on the line before it and is listed in scripts/docs-not-checked.json (the list only shrinks).
// A `// rows: <T>` comment after `const name = …` asserts the type of `name`. A block whose first line is `// <path>.ts` (or `.js`)
// is a file of a project (docs/QUICK-START.md): the blocks of one `##` section are written under that path and check
// together, as scripts/docs-quick-start.ts runs them (DOC-5). Quiet on success.
// Run: npm run docs:check
import { execFile } from "node:child_process"
import { access, mkdir, readFile, rm, writeFile } from "node:fs/promises"
import { dirname, join, relative, resolve } from "node:path"
import { promisify } from "node:util"
import * as z from "zod"

const run = promisify(execFile)
const pages = [
	"README.md",
	"docs/DIALECTS.md",
	"docs/DYNAMIC-QUERIES.md",
	"docs/ERROR_CODES.md",
	"docs/ERRORS.md",
	"docs/MIGRATIONS.md",
	"docs/QUICK-START.md",
	"docs/SUPPORTED-SQL.md",
	"docs/TYPING.md",
	"docs/UNTYPED.md",
	"docs/WHY.md",
	"packages/dbtyper-nest/README.md",
]
const problems: string[] = []
const exists = (path: string) =>
	access(path).then(
		() => true,
		() => false,
	)

const slug = (heading: string) =>
	heading
		.toLowerCase()
		.replace(/[`*_]/g, "")
		.replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
		.replace(/[^\p{L}\p{N} -]/gu, "")
		.replace(/ /g, "-")

type Block = { lang: string; code: string; notChecked: boolean; index: number; section: string }
const parse = (text: string) => {
	const headings = new Set<string>()
	const links: string[] = []
	const blocks: Block[] = []
	const prose: string[] = []
	let fence: { lang: string; lines: string[]; notChecked: boolean } | undefined
	let previous = ""
	let section = ""
	for (const line of text.split("\n")) {
		const open = /^```(\w*)/.exec(line)
		if (fence) {
			if (line.startsWith("```")) {
				blocks.push({ ...fence, code: fence.lines.join("\n"), index: blocks.length + 1, section })
				fence = undefined
			} else fence.lines.push(line)
		} else if (open) fence = { lang: open[1] ?? "", lines: [], notChecked: /<!-- not-checked:/.test(previous) }
		else {
			const heading = /^#{1,6}\s+(.*)$/.exec(line)
			if (heading) headings.add(slug(heading[1] ?? ""))
			if (/^## /.test(line)) section = slug(heading?.[1] ?? "")
			prose.push(line)
		}
		if (line.trim() !== "") previous = line
	}
	const stripped = prose
		.join("\n")
		.replace(/<!--[\s\S]*?-->/g, "")
		.replace(/`[^`\n]*`/g, "")
	for (const m of stripped.matchAll(/\]\(([^)\s]+)\)/g)) links.push(m[1] ?? "")
	return { headings, links, blocks }
}

const parsed = new Map<string, ReturnType<typeof parse>>()
for (const page of pages) parsed.set(page, parse(await readFile(page, "utf-8")))

for (const page of pages) {
	for (const link of parsed.get(page)?.links ?? []) {
		if (/^(https?:|mailto:)/.test(link)) continue
		const [file = "", anchor] = link.split("#")
		const target = file === "" ? page : join(dirname(page), file)
		if (!(await exists(target))) {
			problems.push(`${page}: link ${link} points to a missing file`)
			continue
		}
		if (anchor !== undefined && target.endsWith(".md")) {
			const headings = (parsed.get(target) ?? parse(await readFile(target, "utf-8"))).headings
			if (!headings.has(anchor)) problems.push(`${page}: link ${link} points to a missing heading`)
		}
	}
}

const allowList = z.array(z.string()).parse(JSON.parse(await readFile("scripts/docs-not-checked.json", "utf-8")))
const used = new Set<string>()
const work = resolve("node_modules/.cache/docs-check")
await rm(work, { recursive: true, force: true })
await mkdir(work, { recursive: true })
const files = new Map<string, string>()
const expectations = new Map<string, Map<number, string>>()
const equal = `type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false\n`
for (const page of pages) {
	for (const block of parsed.get(page)?.blocks ?? []) {
		const projectFile = /^\/\/ ([\w./-]+\.(?:ts|js))\n/.exec(block.code)?.[1]
		if (!["ts", "typescript"].includes(block.lang) && !(block.lang === "js" && projectFile)) continue
		const id = `${page}#${block.index}`
		if (block.notChecked) {
			used.add(id)
			if (!allowList.includes(id))
				problems.push(`${id}: not-checked block is not in scripts/docs-not-checked.json`)
			continue
		}
		const asserts: string[] = []
		const lines = block.code.split("\n")
		const expected = new Map<number, string>()
		lines.forEach((line, i) => {
			// `// @ts-expect-error dbtyper:<code>` (DOC-18): the line below must fail with exactly that dbtyper code.
			const code = /^\s*\/\/ @ts-expect-error dbtyper:(\d+)\s*$/.exec(line)?.[1]
			if (code) expected.set(i + 2, code)
		})
		lines.forEach((line, i) => {
			const rows = /^\/\/ (rows|\w+): (.+)$/.exec(line)
			if (!rows) return
			const decl = lines.slice(0, i).findLast(l => /^(const|let) \w+ = /.test(l))
			const name = decl && /^(?:const|let) (\w+)/.exec(decl)?.[1]
			if (name) asserts.push(`export const check${i}: Equal<typeof ${name}, ${rows[2]}> = true`)
		})
		const file = projectFile
			? `sections/${page.replace(/\W+/g, "_")}/${block.section}/${projectFile}`
			: `${page.replace(/\W+/g, "_")}_${block.index}.mts`
		files.set(file, id)
		expectations.set(file, expected)
		const code = lines.map(line => (/^\s*\/\/ @ts-expect-error dbtyper:/.test(line) ? "//" : line)).join("\n")
		await mkdir(dirname(join(work, file)), { recursive: true })
		await writeFile(
			join(work, file),
			file.endsWith(".js") ? `${code}\n` : `${code}\nexport {}\n${equal}${asserts.join("\n")}\n`,
		)
	}
}
for (const id of allowList)
	if (!used.has(id))
		problems.push(`${id}: listed in scripts/docs-not-checked.json but not a not-checked block (remove it)`)

await writeFile(
	join(work, "tsconfig.json"),
	JSON.stringify({
		extends: resolve("tsconfig.json"),
		include: ["*.mts", "sections/**/*.ts", "sections/**/*.js"],
		exclude: [],
		compilerOptions: {
			noEmit: true,
			declaration: false,
			declarationMap: false,
			sourceMap: false,
			allowJs: true,
			checkJs: true,
			experimentalDecorators: true,
			// dbtyper-nest and its NestJS peers are not built or hoisted at this point: read them from the package's folder.
			paths: {
				"dbtyper-nest": [resolve("packages/dbtyper-nest/src/index.ts")],
				"@nestjs/core": [resolve("packages/dbtyper-nest/node_modules/@nestjs/core/index.d.ts")],
			},
		},
	}),
)
const tsc = await run(resolve("node_modules/.bin/tsc"), ["-p", join(work, "tsconfig.json"), "--pretty", "false"]).then(
	() => "",
	(e: { stdout?: string }) => e.stdout ?? String(e),
)
const matched = new Set<string>()
let located = false
for (const line of tsc.split("\n")) {
	const m = /^([^(]+\.(?:m?ts|js))\((\d+),/.exec(line)
	if (!m) continue
	located = true
	const file = relative(work, resolve(m[1] ?? ""))
	const code = expectations.get(file)?.get(Number(m[2]))
	if (code !== undefined) {
		if (line.includes(`[dbtyper:${code}]`)) matched.add(`${file}:${m[2]}`)
		else
			problems.push(
				`${files.get(file)}: line ${m[2]} expected dbtyper:${code}, got ${line.replace(/^[^:]*:/, "")}`,
			)
		continue
	}
	problems.push(`${files.get(file) ?? m[1]}: ${line.replace(/^[^(]*/, "")}`)
}
for (const [file, lines] of expectations)
	for (const [line, code] of lines)
		if (!matched.has(`${file}:${line}`) && !problems.some(p => p.startsWith(`${files.get(file)}: line ${line} `)))
			problems.push(`${files.get(file)}: line ${line} expected an error dbtyper:${code}, got none`)
if (tsc.trim() !== "" && !located) problems.push(`tsc: ${tsc.trim()}`)
await rm(work, { recursive: true, force: true })
if (problems.length > 0) {
	console.error(problems.join("\n"))
	process.exit(1)
}
