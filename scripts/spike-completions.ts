// SPIKE (feat/spike-completions, never merged): drives TypeScript 6's tsserver and TypeScript 7's language server
// over the completion prototype of src/core/sql-completions.ts and prints what an editor would get.
//   node scripts/spike-completions.ts                 the scenario matrix (both dialects, both servers)
//   node scripts/spike-completions.ts --latency       cold / warm / after-edit latency of some scenarios
//   node scripts/spike-completions.ts --scale         10 / 50 / 200 / 1000 tables and columns: latency, answer size,
//                                                     instantiations with the prototype and without it (--base-src)
// Options: --runs N (default 5), --only postgres|sqlite, --base-src DIR (a copy of src/ without the prototype),
// --json FILE (the raw rows). Projects are written to .logs/spike-completions.
import { spawnSync } from "node:child_process"
import { mkdirSync, rmSync, writeFileSync } from "node:fs"
import { join, relative } from "node:path"
import { pathToFileURL } from "node:url"
import { performance } from "node:perf_hooks"
import { parseArgs } from "node:util"
import { lspSession, tsserverSession, type EditorSession, type Position } from "./bench-editor-clients.ts"

const root = join(import.meta.dirname, "..")
const { values: opts } = parseArgs({
	options: {
		runs: { type: "string", default: "5" },
		only: { type: "string" },
		latency: { type: "boolean", default: false },
		scale: { type: "boolean", default: false },
		fixture: { type: "boolean", default: false },
		"base-src": { type: "string" },
		json: { type: "string" },
	},
})
const RUNS = Number(opts.runs)
const OUT = join(root, ".logs/spike-completions")
const TS6_TSC = join(root, "node_modules/typescript/bin/tsc")
const TS6_TSSERVER = join(root, "node_modules/typescript/lib/tsserver.js")
const nativeExe = join(root, "node_modules/@typescript/native/lib/getExePath.js")
const TS7_EXE: string = ((await import(pathToFileURL(nativeExe).href)) as { default: () => string }).default()

type Dialect = "postgres" | "sqlite"
const DIALECTS = (["postgres", "sqlite"] as const).filter(d => opts.only === undefined || d === opts.only)

// ---------------------------------------------------------------------------------------------------------------
// Projects: the schema is written as the type `database()` returns (no migrations to parse), so the numbers are
// those of the query alone.

function tableType(d: Dialect, columns: string[]): string {
	const cols = columns
		.map(c => `${c}: { type: "${c === "id" ? "integer" : "text"}"; arg: null; nullable: ${c !== "id"} }`)
		.join("; ")
	const order = columns.map(c => `"${c}"`).join(", ")
	const rowid = d === "sqlite" ? " & { rowid_table: true }" : ""
	return `{ kind: "table"; columns: { ${cols} }; column_facts: { id: { nullability: "not_null" } }; constraints: {} }${rowid} & { order: [${order}] }`
}

function schemaSource(d: Dialect, tables: number, columns: number, src: string, dir: string): string {
	const rel = (to: string) => {
		const r = relative(dir, join(src, to))
		return r.startsWith(".") ? r : `./${r}`
	}
	const pad = (i: number) => String(i).padStart(4, "0")
	const userColumns = [
		"id",
		"name",
		"email",
		...Array.from({ length: Math.max(0, columns - 3) }, (_, i) => `col_${pad(i + 1)}`),
	]
	const sets = [
		`users: ${tableType(d, userColumns)}`,
		`posts: ${tableType(d, ["id", "user_id", "title"])}`,
		...Array.from(
			{ length: Math.max(0, tables - 2) },
			(_, i) => `tbl_${pad(i + 1)}: ${tableType(d, ["id", "a", "b"])}`,
		),
	].join("\n\t\t\t\t")
	const db =
		d === "postgres"
			? `{ defaultSchema: "public"; schemas: { public: { sets: {\n\t\t\t\t${sets}\n\t\t\t}; types: {} } } }`
			: `{ defaultSchema: "main"; schemas: { main: { sets: {\n\t\t\t\t${sets}\n\t\t\t}; types: {} }; temp: { sets: {}; types: {} } } } & { dialect: "sqlite" }`
	const config =
		d === "postgres"
			? `import type { PostgresDriver as Config } from "${rel("postgres/index.ts")}"`
			: `import type { SqliteDriver as Config } from "${rel("sqlite/index.ts")}"`
	return (
		`import type { DataBase } from "${rel("core/sql-database.ts")}"\n${config}\n\n` +
		`export declare const db: DataBase<\n\t${db},\n\tConfig\n>\n`
	)
}

type Project = { dir: string; file: string; text: string; cursor: Position }

/** Writes one project: `schema.ts` and `q.ts` with `code` (its `|` is the cursor and is removed). */
function writeProject(
	name: string,
	d: Dialect,
	tables: number,
	columns: number,
	code: string,
	src = join(root, "src"),
): Project {
	const dir = join(OUT, name)
	rmSync(dir, { recursive: true, force: true })
	mkdirSync(dir, { recursive: true })
	writeFileSync(join(dir, "schema.ts"), schemaSource(d, tables, columns, src, dir))
	const head = `import { db } from "./schema.ts"\n\nexport const rows = `
	const at = code.indexOf("|")
	const text = head + code.slice(0, at) + code.slice(at + 1) + "\n"
	const before = (head + code.slice(0, at)).split("\n")
	writeFileSync(join(dir, "q.ts"), text)
	const ext = relative(dir, join(root, "tsconfig.json"))
	writeFileSync(join(dir, "tsconfig.json"), JSON.stringify({ extends: ext, include: ["*.ts"], exclude: [] }) + "\n")
	return {
		dir,
		file: join(dir, "q.ts"),
		text,
		cursor: { line: before.length - 1, character: (before.at(-1) ?? "").length },
	}
}

// ---------------------------------------------------------------------------------------------------------------
// One answer of a server, in one shape.

type Range = { start: Position; end: Position }
type Item = { label: string; newText: string; filterText: string; sortText: string; insert?: Range; replace?: Range }
type Answer = { items: Item[]; other: number; bytes: number; incomplete: boolean }

const offsetOf = (text: string, at: Position) =>
	text
		.split("\n")
		.slice(0, at.line)
		.reduce((n, l) => n + l.length + 1, 0) + at.character

function fromTsserver(body: any): Answer {
	const span = (s: any): Range | undefined =>
		s && {
			start: { line: s.start.line - 1, character: s.start.offset - 1 },
			end: { line: s.end.line - 1, character: s.end.offset - 1 },
		}
	const entries: any[] = body?.entries ?? []
	const strings = entries.filter(e => e.kind === "string")
	return {
		items: strings.map(e => {
			const r = span(e.replacementSpan) ?? span(body?.optionalReplacementSpan)
			return {
				label: e.name,
				newText: e.insertText ?? e.name,
				filterText: e.filterText ?? e.name,
				sortText: e.sortText,
				...(r ? { insert: r, replace: r } : {}),
			}
		}),
		other: entries.length - strings.length,
		bytes: JSON.stringify(body ?? null).length,
		incomplete: body?.isIncomplete === true,
	}
}

function fromLsp(result: any): Answer {
	const list: any[] = Array.isArray(result) ? result : (result?.items ?? [])
	const defaults = Array.isArray(result) ? undefined : result?.itemDefaults?.editRange
	// kind 21 is Constant, what the TypeScript 7 server gives a string literal; anything else is a global and so on
	const strings = list.filter(i => i.kind === 21 || i.kind === 12 || i.kind === 1)
	const ranges = (i: any): { insert?: Range; replace?: Range } => {
		const e = i.textEdit ?? defaults
		if (!e) return {}
		if (e.range) return { insert: e.range, replace: e.range }
		return { insert: e.insert, replace: e.replace }
	}
	return {
		items: strings.map(i => ({
			label: i.label,
			newText: i.textEdit?.newText ?? i.textEditText ?? i.insertText ?? i.label,
			filterText: i.filterText ?? i.label,
			sortText: i.sortText ?? i.label,
			...ranges(i),
		})),
		other: list.length - strings.length,
		bytes: JSON.stringify(result ?? null).length,
		incomplete: !Array.isArray(result) && result?.isIncomplete === true,
	}
}

type Server = { name: string; make: (p: Project) => EditorSession; read: (raw: any) => Answer }
const SERVERS: Server[] = [
	{ name: "tsserver 6", make: p => tsserverSession(TS6_TSSERVER, p.file, p.dir), read: fromTsserver },
	{ name: "lsp 7", make: p => lspSession(TS7_EXE, p.file, p.dir), read: fromLsp },
]

// ---------------------------------------------------------------------------------------------------------------
// What VS Code does with an answer (a model of its documented rules, not VS Code itself):
// - an edit range must be on one line and hold the cursor; the built-in TypeScript extension cuts a longer range of
//   tsserver to the END OF ITS FIRST LINE (typescript-language-features, completions.ts);
// - the filter word is the text from the start of the range to the cursor; an item stays when the word is a
//   case-insensitive subsequence of its filterText (fuzzy match).

const isSubsequence = (word: string, text: string) => {
	let i = 0
	for (const ch of text.toLowerCase()) if (ch === word[i]) i++
	return i === word.length
}

function vscodeView(p: Project, a: Answer, expected: string) {
	const first = a.items[0]
	const range = first?.replace
	if (!first || !range) return { range: "-", word: "-", kept: [] as string[], inserted: "-", ok: false }
	const multiLine = range.start.line !== range.end.line
	const holdsCursor = range.start.line === p.cursor.line && range.start.character <= p.cursor.character
	const covered = p.text.slice(offsetOf(p.text, range.start), offsetOf(p.text, range.end))
	const word = holdsCursor
		? p.text.slice(offsetOf(p.text, range.start), offsetOf(p.text, p.cursor)).toLowerCase()
		: undefined
	const kept = word === undefined ? [] : a.items.filter(i => isSubsequence(word, i.filterText)).map(i => i.label)
	const item = a.items.find(i => i.label === expected)
	const inserted = item
		? p.text.slice(0, offsetOf(p.text, range.start)) + item.newText + p.text.slice(offsetOf(p.text, range.end))
		: undefined
	return {
		range: `${multiLine ? "multi-line" : "one line"}, ${JSON.stringify(covered)}`,
		word: word === undefined ? "(cursor is not on the first line of the range)" : JSON.stringify(word),
		kept,
		inserted:
			inserted === undefined
				? "(expected label is not in the list)"
				: (inserted.split("rows = ")[1]?.trim() ?? ""),
		ok: !multiLine && holdsCursor && kept.includes(expected),
	}
}

// ---------------------------------------------------------------------------------------------------------------

type Scenario = { name: string; code: string; expected: string; trigger?: string }
const SCENARIOS: Scenario[] = [
	{ name: "FROM, nothing typed", code: `db.query("select * from |")`, expected: "select * from users" },
	{
		name: "FROM, typed after a space (trigger ' ')",
		code: `db.query("select * from |")`,
		expected: "select * from users",
		trigger: " ",
	},
	{ name: "FROM, prefix", code: `db.query("select * from us|")`, expected: "select * from users" },
	{
		name: "JOIN, prefix",
		code: `db.query("select * from users join po|")`,
		expected: "select * from users join posts",
	},
	{
		name: "SELECT column, cursor mid-string",
		code: `db.query("select na| from users")`,
		expected: "select name from users",
	},
	{
		name: "SELECT 2nd column, mid-string",
		code: `db.query("select id, em| from users")`,
		expected: "select id, email from users",
	},
	{
		name: "WHERE, nothing typed",
		code: `db.query("select * from users where |")`,
		expected: "select * from users where name",
	},
	{
		name: "WHERE, prefix",
		code: `db.query("select * from users where na|")`,
		expected: "select * from users where name",
	},
	{
		name: "WHERE with params (2nd overload)",
		code: `db.query("select * from users where na| = :n", { n: "x" })`,
		expected: "select * from users where name = :n",
	},
	{ name: "stream(), FROM prefix", code: `db.stream("select id from us|")`, expected: "select id from users" },
	{ name: "single quotes", code: `db.query('select * from us|')`, expected: "select * from users" },
	{ name: "template, one line", code: "db.query(`select * from us|`)", expected: "select * from users" },
	{
		name: "template, 3 lines, cursor on line 1",
		code: "db.query(`select na|\n\tfrom users\n\twhere id = 1`)",
		expected: "select name\n\tfrom users\n\twhere id = 1",
	},
	{
		name: "template, 4 lines, cursor on line 3",
		code: "db.query(`\n\tselect id, name\n\tfrom us|\n`)",
		expected: "\n\tselect id, name\n\tfrom users\n",
	},
	{
		name: "template with ${} substitution",
		code: "db.query(`select * from us| where id = ${1}`)",
		expected: "select * from users",
	},
]

async function ask(server: Server, p: Project, trigger?: string): Promise<Answer> {
	const session = server.make(p)
	try {
		await session.start()
		await session.open()
		// tsserver answers "No content available." (a failed request) when it has no completions at all
		return server.read(await session.completionRaw(p.cursor, trigger).catch(() => null))
	} finally {
		await session.close()
	}
}

const rows: Record<string, unknown>[] = []
const show = (s: string) => JSON.stringify(s)

async function matrix() {
	for (const d of DIALECTS)
		for (const [n, s] of SCENARIOS.entries()) {
			const p = writeProject(`${d}-s${n}`, d, 6, 5, s.code)
			for (const server of SERVERS) {
				const a = await ask(server, p, s.trigger)
				const v = vscodeView(p, a, s.expected)
				const ordered = [...a.items].sort((x, y) =>
					x.sortText < y.sortText ? -1 : x.sortText > y.sortText ? 1 : 0,
				)
				rows.push({
					dialect: d,
					scenario: s.name,
					code: s.code,
					server: server.name,
					strings: a.items.length,
					other: a.other,
					labels: ordered.map(i => i.label),
					sortTexts: [...new Set(a.items.map(i => i.sortText))],
					newTextDiffers: a.items.filter(i => i.newText !== i.label).map(i => [i.label, i.newText]),
					insertEqualsReplace: JSON.stringify(a.items[0]?.insert) === JSON.stringify(a.items[0]?.replace),
					...v,
				})
				console.log(
					`${d} | ${s.name} | ${server.name} | ${a.items.length} strings + ${a.other} other | ` +
						`${ordered
							.slice(0, 4)
							.map(i => show(i.label))
							.join(", ")}${ordered.length > 4 ? ", …" : ""} | ` +
						`range ${v.range} | word ${v.word} | kept ${v.kept.length}: ${v.kept.slice(0, 3).map(show).join(", ")} | ` +
						`inserted ${show(v.inserted)} | ${v.ok ? "OK" : "FAIL"}`,
				)
			}
		}
}

const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] ?? NaN
async function timed<T>(f: () => Promise<T>): Promise<[number, T]> {
	const t = performance.now()
	const value = await f()
	return [performance.now() - t, value]
}

/** Cold (open + first request), warm (again) and after-edit (one character typed, then deleted) completion latency. */
async function latencyOf(server: Server, p: Project) {
	const cold: number[] = []
	const warm: number[] = []
	const edited: number[] = []
	let answer: Answer = { items: [], other: 0, bytes: 0, incomplete: false }
	for (let run = 0; run < RUNS; run++) {
		const session = server.make(p)
		try {
			await session.start()
			const [c, raw] = await timed(async () => {
				await session.open()
				return session.completionRaw(p.cursor).catch(() => null)
			})
			cold.push(c)
			answer = server.read(raw)
			warm.push((await timed(() => session.completionRaw(p.cursor).catch(() => null)))[0])
			// one more letter of the name, then back: the statement text changes, so its check runs again
			const next = { line: p.cursor.line, character: p.cursor.character + 1 }
			edited.push(
				(
					await timed(async () => {
						await session.edit(p.cursor, "e", false)
						return session.completionRaw(next).catch(() => null)
					})
				)[0],
			)
			edited.push(
				(
					await timed(async () => {
						await session.edit(p.cursor, "", true)
						return session.completionRaw(p.cursor).catch(() => null)
					})
				)[0],
			)
		} finally {
			await session.close()
		}
	}
	return {
		cold: Math.round(median(cold)),
		warm: Math.round(median(warm)),
		edited: Math.round(median(edited)),
		answer,
	}
}

function instantiations(dir: string, ts: "7" | "6"): number {
	const [cmd, args] = ts === "7" ? [TS7_EXE, []] : [process.execPath, [TS6_TSC]]
	const r = spawnSync(cmd, [...args, "--noEmit", "--extendedDiagnostics", "-p", dir], {
		encoding: "utf8",
		maxBuffer: 1 << 26,
	})
	return Number(/^Instantiations:\s+(\d+)/m.exec(r.stdout + r.stderr)?.[1] ?? NaN)
}

async function latency() {
	const picks = [
		`db.query("select * from us|")`,
		`db.query("select na| from users")`,
		`db.query("select * from users where na| = :n", { n: "x" })`,
		"db.query(`select * from us|`)",
	]
	for (const d of DIALECTS)
		for (const [n, code] of picks.entries()) {
			const p = writeProject(`${d}-l${n}`, d, 40, 8, code)
			for (const server of SERVERS) {
				const l = await latencyOf(server, p)
				rows.push({
					dialect: d,
					code,
					server: server.name,
					cold: l.cold,
					warm: l.warm,
					edited: l.edited,
					strings: l.answer.items.length,
				})
				console.log(
					`${d} | ${code} | ${server.name} | cold ${l.cold} ms | warm ${l.warm} ms | after edit ${l.edited} ms | ${l.answer.items.length} strings`,
				)
			}
		}
}

async function scale() {
	const base = opts["base-src"]
	for (const d of DIALECTS)
		for (const kind of ["tables", "columns"] as const)
			for (const n of [10, 50, 200, 1000]) {
				const code =
					kind === "tables" ? `db.query("select * from us|")` : `db.query("select * from users where na|")`
				const [tables, columns] = kind === "tables" ? [n, 3] : [3, n]
				const p = writeProject(`${d}-${kind}-${n}`, d, tables, columns, code)
				const valid = writeProject(
					`${d}-${kind}-${n}-valid`,
					d,
					tables,
					columns,
					code.replace("us|", "users|").replace("na|", "name|"),
				)
				const row: Record<string, unknown> = { dialect: d, kind, n }
				row.inst7 = instantiations(p.dir, "7")
				row.inst6 = instantiations(p.dir, "6")
				row.valid7 = instantiations(valid.dir, "7")
				if (base !== undefined) {
					const b = writeProject(`${d}-${kind}-${n}-base`, d, tables, columns, code, base)
					const bv = writeProject(
						`${d}-${kind}-${n}-base-valid`,
						d,
						tables,
						columns,
						code.replace("us|", "users|").replace("na|", "name|"),
						base,
					)
					row.baseInst7 = instantiations(b.dir, "7")
					row.baseInst6 = instantiations(b.dir, "6")
					row.baseValid7 = instantiations(bv.dir, "7")
				}
				for (const server of SERVERS) {
					const l = await latencyOf(server, p)
					row[`${server.name} cold`] = l.cold
					row[`${server.name} warm`] = l.warm
					row[`${server.name} edited`] = l.edited
					row[`${server.name} strings`] = l.answer.items.length
					row[`${server.name} kB`] = Math.round(l.answer.bytes / 1024)
				}
				rows.push(row)
				console.log(JSON.stringify(row))
			}
}

/**
 * The same latency on the bench:editor fixture (#219: 40 tables, 200 migrations): a short failing query and the
 * 30-line report query with its last joined table misspelled, each in a file of its own next to the fixture's.
 */
async function fixture() {
	const { writeEditorFixture } = await import("../test/bench/editor-fixture.ts")
	const { readFileSync } = await import("node:fs")
	for (const f of writeEditorFixture(join(OUT, "fixture"), root).filter(
		x => opts.only === undefined || x.name === opts.only,
	)) {
		const report = readFileSync(f.reportFile, "utf8")
		const cases: [string, string][] = [
			[
				"short query",
				`import { db } from "./schema.ts"\n\nexport const rows = db.query("select id, email from us|")\n`,
			],
			["report query, one line of 30 wrong", report.replace("left join reviews r", "left join rev| r")],
		]
		for (const [what, source] of cases) {
			const at = source.indexOf("|")
			if (at < 0) throw new Error(`spike: no cursor in ${what}`)
			const text = source.slice(0, at) + source.slice(at + 1)
			const before = source.slice(0, at).split("\n")
			const file = join(f.dir, "spike.ts")
			writeFileSync(file, text)
			const p: Project = {
				dir: f.dir,
				file,
				text,
				cursor: { line: before.length - 1, character: (before.at(-1) ?? "").length },
			}
			for (const server of SERVERS) {
				const l = await latencyOf(server, p)
				const v = vscodeView(p, l.answer, "")
				rows.push({
					dialect: f.name,
					what,
					server: server.name,
					cold: l.cold,
					warm: l.warm,
					edited: l.edited,
					strings: l.answer.items.length,
				})
				console.log(
					`${f.name} | ${what} | ${server.name} | cold ${l.cold} ms | warm ${l.warm} ms | after edit ${l.edited} ms | ${l.answer.items.length} strings | range ${v.range.slice(0, 60)}`,
				)
			}
		}
	}
}

if (opts.fixture) await fixture()
else if (opts.scale) await scale()
else if (opts.latency) await latency()
else await matrix()
if (opts.json !== undefined) writeFileSync(opts.json, JSON.stringify(rows, null, "\t") + "\n")
