// `dbtyper cache` (CACHE-3, #457): writes the type-level schema cache of the project in `dir`.
// 1. Empties the cache file, so the run checks every chain in full (src/core/schema-cache.ts).
// 2. `tsc --listFilesOnly` of ./tsconfig.json; the modules that call `sqlMigrations` are the chain modules.
// 3. One declaration emit (`--noCheck`) of a generated file that, with the global `record: true`, reads each exported
//    database's record: its root key, its valid `apply` steps (their SQL, from the types: a chain module need not run)
//    and the schema after them, printed as nested plain literals.
// 4. Writes the step trie and each chain's newest schema in the stored form (./type-text.ts) to the cache file.
import { execFile } from "node:child_process"
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { dirname, join, relative, resolve } from "node:path"
import { promisify } from "node:util"

import { parseType, propOf, storedForm, type TypeNode } from "./type-text.ts"

const run = promisify(execFile)

class CacheError extends Error {
	override readonly name = "CacheError"
}

const exists = async (path: string) => (await stat(path).catch(() => undefined)) !== undefined

/** The dbtyper package this module belongs to: its types entry and its shipped cache file. */
const PACKAGE_ROOT = import.meta.filename.includes("/dist/src/")
	? join(import.meta.dirname, "../../..")
	: join(import.meta.dirname, "../..")
const TYPES_ENTRY = import.meta.filename.endsWith(".ts")
	? join(PACKAGE_ROOT, "src/index.ts")
	: join(PACKAGE_ROOT, "dist/src/index.js")
const PACKAGE_CACHE_FILE = join(PACKAGE_ROOT, "cache/index.d.ts")
const EMPTY =
	'// The type-level schema cache (CACHE-2), shipped empty: `dbtyper cache` replaces this file (README, "Faster hovers").\nexport {}\n'

/** TypeScript 7 of the project (`@typescript/native` or `typescript` in `dir` or a folder above it, else above dbtyper). */
export async function findTsc(dir: string): Promise<string> {
	for (const start of [resolve(dir), PACKAGE_ROOT])
		for (let d = start; ; d = dirname(d)) {
			for (const name of ["@typescript/native", "typescript"]) {
				const tsc = join(d, "node_modules", name, "bin", "tsc")
				if (await exists(tsc)) return tsc
			}
			if (dirname(d) === d) break
		}
	throw new CacheError(`typescript is not installed (looked above ${dir})`)
}

const tsc = (exe: string, args: string[]) =>
	run(process.execPath, [exe, ...args, "--pretty", "false"], { maxBuffer: 1 << 28 }).then(
		r => ({ ok: true, out: r.stdout }),
		(e: { stdout?: string; stderr?: string }) => ({ ok: false, out: `${e.stdout ?? ""}${e.stderr ?? ""}` }),
	)

/** CACHE-3: `out` is the cache file (the package's own by default; the editor bench writes one into its fixture). */
export async function writeSchemaCache(
	dir: string,
	out = PACKAGE_CACHE_FILE,
): Promise<{ file: string; chains: number; steps: number }> {
	const config = join(resolve(dir), "tsconfig.json")
	if (!(await exists(config))) throw new CacheError(`no tsconfig.json in ${resolve(dir)}`)
	const exe = await findTsc(dir)
	const listed = await tsc(exe, ["-p", config, "--listFilesOnly"])
	if (!listed.ok) throw new CacheError(`the project of ${config} cannot be loaded:\n${listed.out.slice(0, 2000)}`)
	await writeFile(out, EMPTY)
	const modules: string[] = []
	for (const file of listed.out.split("\n").map(l => l.trim())) {
		if (file === "" || file.includes("/node_modules/") || /\.d\.[cm]?ts$/.test(file)) continue
		if ((await readFile(file, "utf8").catch(() => "")).includes("sqlMigrations")) modules.push(file)
	}
	const records = modules.length === 0 ? [] : await readRecords(exe, config, modules)
	const text = cacheText(records, relative(dirname(out), TYPES_ENTRY))
	await writeFile(out, text.file)
	return { file: out, chains: records.length, steps: text.steps }
}

type ChainRecord = { root: string; sql: string[]; state: TypeNode }

async function readRecords(exe: string, config: string, modules: string[]): Promise<ChainRecord[]> {
	const work = await mkdtemp(join(tmpdir(), "dbtyper-cache-"))
	try {
		await writeFile(
			join(work, "record.d.ts"),
			"export {}\ndeclare global {\n\tinterface DbtyperSchemaCache {\n\t\trecord: true\n\t}\n}\n",
		)
		await writeFile(
			join(work, "gen.ts"),
			`import type { CacheRecordsOf } from ${JSON.stringify(TYPES_ENTRY)}\n` +
				modules.map((m, i) => `import type * as M${i} from ${JSON.stringify(m)}\n`).join("") +
				"declare function recordOf<T>(): { [K in keyof T]: T[K] }\n" +
				modules.map((_, i) => `export const m${i} = recordOf<CacheRecordsOf<typeof M${i}>>()\n`).join(""),
		)
		await writeFile(
			join(work, "tsconfig.json"),
			JSON.stringify({
				extends: config,
				compilerOptions: {
					noEmit: false,
					declaration: true,
					emitDeclarationOnly: true,
					noCheck: true,
					allowImportingTsExtensions: true,
					declarationMap: false,
					sourceMap: false,
					composite: false,
					incremental: false,
					rootDir: "/",
					outDir: join(work, "out"),
				},
				files: ["gen.ts", "record.d.ts"],
				include: [],
			}),
		)
		// The emit also writes the chain modules' own declarations (into `out`, thrown away); their errors do not matter.
		const emit = await tsc(exe, ["-p", join(work, "tsconfig.json")])
		// rootDir "/": the output mirrors the absolute path
		const text = await readFile(join(work, "out", work, "gen.d.ts"), "utf8").catch(() => {
			throw new CacheError(`the declaration emit failed:\n${emit.out.slice(0, 2000)}`)
		})
		const records: ChainRecord[] = []
		for (const declared of text.split(/^export declare const m\d+: /m).slice(1)) {
			const exported = parseType(declared.replace(/;\s*(\/\/.*\s*)*$/, ""))
			if (exported.kind !== "object") continue
			for (const [, record] of exported.props) {
				const root = propOf(record, "root")
				const sql = propOf(record, "sql")
				const state = propOf(record, "state")
				if (root?.kind !== "atom" || sql?.kind !== "tuple" || state === undefined) continue
				records.push({ root: root.text, sql: sql.items.map(s => (s.kind === "atom" ? s.text : "")), state })
			}
		}
		return records
	} finally {
		await rm(work, { recursive: true, force: true })
	}
}

/** The cache file: the step trie of every chain (shared prefixes share nodes) and each chain's last schema. */
function cacheText(records: ChainRecord[], typesImport: string): { file: string; steps: number } {
	const steps = new Map<string, Map<string, string>>()
	const states = new Map<string, string>()
	let nodes = 0
	for (const r of records) {
		let node = r.root
		for (const sql of r.sql) {
			const next = steps.get(node) ?? new Map<string, string>()
			steps.set(node, next)
			if (!next.has(sql)) next.set(sql, JSON.stringify(`n${++nodes}`))
			node = next.get(sql)!
		}
		if (!states.has(node)) states.set(node, storedForm(r.state))
	}
	const body = (map: Map<string, string>, tabs: string) => [...map].map(([k, v]) => `${tabs}${k}: ${v}\n`).join("")
	const file =
		"// Written by `dbtyper cache` (CACHE-3): the type-level schema cache of this project. Not to be edited or committed;\n" +
		"// `npm ci` empties it, `dbtyper cache` writes it again (src/core/schema-cache.ts in dbtyper).\n" +
		`import type { ObjectOf, SchemaOf, TypedSchemaOf } from ${JSON.stringify(typesImport.startsWith(".") ? typesImport : `./${typesImport}`)}\n\n` +
		"declare global {\n\tinterface DbtyperSchemaCache {\n\t\tsteps: {\n" +
		[...steps].map(([node, next]) => `\t\t\t${node}: {\n${body(next, "\t\t\t\t")}\t\t\t}\n`).join("") +
		"\t\t}\n\t\tstates: {\n" +
		body(states, "\t\t\t") +
		"\t\t}\n\t}\n}\n"
	return { file, steps: nodes }
}
