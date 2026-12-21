// DOC-5: runs the quick starts of docs/QUICK-START.md as written, against the packed packages. For each `##` section it
// packs `dbtyper` (and `dbtyper-nest`) once, writes the files of the section's blocks (a block whose first line is
// `// <path>`) into a fresh folder, runs the `sh` blocks' lines with the package names replaced by the tarballs
// (`mkdir`/`cd` lines are skipped: the folder exists), and compares what the `src/main.ts` line prints with the
// section's `output` block. A section that uses `DATABASE_URL` gets a fresh database on the server of DBTYPER_PG_URL;
// without that variable such sections are skipped. Needs the network (npm install) and a built `dist/`.
// Run: DBTYPER_PG_URL=postgres://postgres:postgres@127.0.0.1:5432/postgres npm run docs:quick-start
import { execFile } from "node:child_process"
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { dirname, join, resolve } from "node:path"
import { promisify } from "node:util"
import postgres from "postgres"
import * as z from "zod"

const run = promisify(execFile)
const serverUrl = z.object({ DBTYPER_PG_URL: z.string().optional() }).parse(process.env).DBTYPER_PG_URL

type Section = { title: string; files: Map<string, string>; commands: string[]; output: string | undefined }
const sections: Section[] = []
let fence: { lang: string; lines: string[] } | undefined
for (const line of (await readFile("docs/QUICK-START.md", "utf-8")).split("\n")) {
	const section = sections.at(-1)
	if (fence) {
		if (!line.startsWith("```")) {
			fence.lines.push(line)
			continue
		}
		const [first = "", ...rest] = fence.lines
		const path = /^\/\/ ([\w./-]+)$/.exec(first)?.[1]
		if (section && path) section.files.set(path, rest.join("\n") + "\n")
		else if (section && fence.lang === "sh") section.commands.push(...fence.lines)
		else if (section && fence.lang === "output") section.output = fence.lines.join("\n")
		fence = undefined
	} else if (line.startsWith("```")) fence = { lang: line.slice(3), lines: [] }
	else if (line.startsWith("## "))
		sections.push({ title: line.slice(3), files: new Map(), commands: [], output: undefined })
}
const quickStarts = sections.filter(s => s.files.size > 0)
if (quickStarts.length !== 4) throw new Error(`expected 4 quick starts, found ${quickStarts.length}`)

const tarballs = await mkdtemp(join(tmpdir(), "dbtyper-tarballs-"))
const pack = async (args: string[]) => {
	const { stdout } = await run("npm", ["pack", "--pack-destination", tarballs, "--json", ...args])
	return resolve(tarballs, z.tuple([z.object({ filename: z.string() })]).parse(JSON.parse(stdout))[0].filename)
}
const tarball: Record<string, string> = {
	dbtyper: await pack(["--ignore-scripts"]),
	"dbtyper-nest": await pack(["-w", "packages/dbtyper-nest"]),
}

// `npm pack` of dbtyper-nest builds its dist/, which only the tarball needs; lint would read it as source
await rm("packages/dbtyper-nest/dist", { recursive: true, force: true })

const failures: string[] = []
for (const section of quickStarts) {
	const needsDatabase = section.commands.some(c => c.includes("DATABASE_URL"))
	if (needsDatabase && !serverUrl) {
		console.log(`skipped ${section.title}: DBTYPER_PG_URL is not set`)
		continue
	}
	const dir = await mkdtemp(join(tmpdir(), "dbtyper-quick-start-"))
	const database = `quick_start_${Date.now()}_${Math.floor(Math.random() * 1e6)}`
	const admin = needsDatabase && serverUrl ? postgres(serverUrl, { max: 1 }) : undefined
	try {
		await admin?.unsafe(`create database ${database}`)
		const url = serverUrl && admin ? `${serverUrl.replace(/\/[^/]*$/, "")}/${database}` : ""
		for (const [path, text] of section.files) {
			await mkdir(dirname(join(dir, path)), { recursive: true })
			await writeFile(join(dir, path), path.endsWith(".json") ? text.replace(/^\/\/.*\n/, "") : text)
		}
		let printed = ""
		for (const command of section.commands) {
			if (/^(mkdir|cd) /.test(command) || command.trim() === "") continue
			const line = command
				.split(" ")
				.map(word => tarball[word] ?? word)
				.join(" ")
				.replace(/DATABASE_URL=\S+/, `DATABASE_URL=${url}`)
			const { stdout } = await run("sh", ["-c", line], { cwd: dir, maxBuffer: 1 << 26 }).catch(
				(e: { stderr?: string; stdout?: string }) => {
					throw new Error(`${line}\n${e.stdout ?? ""}${e.stderr ?? ""}`)
				},
			)
			if (line.includes("src/main.ts")) printed = stdout.trim()
		}
		if (section.output === undefined || printed !== section.output.trim())
			failures.push(
				`${section.title}: printed\n${printed}\nbut the page shows\n${section.output ?? "(no output block)"}`,
			)
		else console.log(`ok ${section.title}`)
	} catch (error) {
		failures.push(`${section.title}: ${error instanceof Error ? error.message : String(error)}`)
	} finally {
		await admin?.unsafe(`drop database if exists ${database}`).catch(() => undefined)
		await admin?.end()
		await rm(dir, { recursive: true, force: true })
	}
}
await rm(tarballs, { recursive: true, force: true })
if (failures.length > 0) {
	console.error(failures.join("\n\n"))
	process.exit(1)
}
