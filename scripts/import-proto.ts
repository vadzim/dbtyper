// Prototype CLI for spec issue #34 (migration import). Not a package bin yet (IMP-Q5 is open).
//   node scripts/import-proto.ts <prisma|drizzle|golang-migrate|flyway> <source-dir> [--dialect postgres|sqlite] [--out chain.ts]
//     writes the chain file (one .apply per migration) to --out, or to stdout.
//   node scripts/import-proto.ts <format> <source-dir> --probe <work-dir> [--granularity statement|migration]
//     writes the chain into <work-dir> (inside this repository), type-checks it with tsc and prints, as JSON, how many
//     steps dbtyper accepts, the errors by code and the check time. Run it through ~/work/dbtyper/heavy.
//     --order-fk (measurement only, never the import): inside each migration, a CREATE TABLE is moved after the
//     CREATE TABLEs of the same migration that its REFERENCES name, to see what a history costs once forward
//     foreign-key references are typed.
import { spawnSync } from "node:child_process"
import { mkdirSync, writeFileSync } from "node:fs"
import { dirname, join, relative, resolve } from "node:path"
import { fileURLToPath } from "node:url"

import { renderChain, type ChainOptions } from "../src/import/import-chain.ts"
import { readMigrationHistory, type ImportDialect, type ImportFormat } from "../src/import/import-history.ts"
import { splitStatements } from "../src/import/import-split.ts"

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..")
const [format, source, ...rest] = process.argv.slice(2)
const flag = (name: string) => (rest.includes(name) ? rest[rest.indexOf(name) + 1] : undefined)

if (format === undefined || source === undefined) {
	console.error("usage: import-proto.ts <format> <source-dir> [--dialect d] [--out file | --probe dir]")
	process.exit(1)
}

try {
	const history = readMigrationHistory(format as ImportFormat, source)
	const options: ChainOptions = {}
	const dialect = flag("--dialect") as ImportDialect | undefined
	if (dialect !== undefined) options.dialect = dialect
	const workDir = flag("--probe")
	if (workDir === undefined) {
		const chain = renderChain(history, options)
		const out = flag("--out")
		if (out === undefined) process.stdout.write(chain.text)
		else writeFileSync(out, chain.text)
		console.error(`${history.migrations.length} migration(s), ${history.skippedDown} down file(s) not read`)
	} else {
		probe(resolve(workDir))
	}

	/**
	 * The statements of one migration; inside each run of consecutive CREATE TABLEs, a table comes after the tables of
	 * the same run that its REFERENCES name.
	 */
	function orderByReferences(sql: string, dialect: ImportDialect): string {
		const created = (s: string) =>
			/^create\s+table\s+(?:if\s+not\s+exists\s+)?[`"[]?(\w+)/i.exec(s)?.[1]?.toLowerCase()
		const out: string[] = []
		let run = new Map<string, string>()
		const flush = () => {
			const done = new Set<string>()
			const visit = (name: string, statement: string) => {
				if (done.has(name)) return
				done.add(name)
				for (const ref of statement.matchAll(/references\s+[`"[]?(\w+)/gi)) {
					const target = ref[1]!.toLowerCase()
					if (run.has(target)) visit(target, run.get(target)!)
				}
				out.push(statement)
			}
			for (const [name, statement] of run) visit(name, statement)
			run = new Map()
		}
		for (const s of splitStatements(sql, dialect)) {
			const name = created(s)
			if (name !== undefined && !run.has(name)) run.set(name, s)
			else {
				flush()
				out.push(s)
			}
		}
		flush()
		return out.join("\n")
	}

	function probe(dir: string) {
		const granularity = flag("--granularity") === "migration" ? "migration" : "statement"
		if (rest.includes("--order-fk")) {
			const d = options.dialect ?? history.dialect ?? "postgres"
			for (const m of history.migrations) m.sql = orderByReferences(m.sql, d)
		}
		const toSrc = relative(dir, join(root, "src"))
		const chain = renderChain(history, {
			...options,
			granularity,
			imports: {
				dbtyper: `${toSrc}/index.ts`,
				driver: `${toSrc}/${options.dialect ?? history.dialect}/index.ts`,
			},
		})
		mkdirSync(dir, { recursive: true })
		writeFileSync(join(dir, "chain.ts"), chain.text)
		writeFileSync(
			join(dir, "tsconfig.json"),
			JSON.stringify({ extends: relative(dir, join(root, "tsconfig.json")), include: ["chain.ts"], exclude: [] }),
		)
		const started = Date.now()
		const tsc = spawnSync(
			join(root, "node_modules/.bin/tsc"),
			["--noEmit", "-p", join(dir, "tsconfig.json"), "--pretty", "false", "--extendedDiagnostics"],
			{ encoding: "utf-8", maxBuffer: 1 << 28 },
		)
		const seconds = (Date.now() - started) / 1000
		const stepAt = new Map(chain.steps.map(s => [s.line, s]))
		const failed = new Map<number, string>()
		const other: string[] = []
		for (const line of tsc.stdout.split("\n")) {
			const m = /^[^(]*chain\.ts\((\d+),\d+\): error (TS\d+): (.*)$/.exec(line)
			if (m === null) continue
			const step = stepAt.get(Number(m[1]))
			const code = /error \[dbtyper:(\d+)\]: ([^"']*)/.exec(m[3]!)
			if (step === undefined) other.push(line.slice(0, 200))
			else if (!failed.has(step.line)) failed.set(step.line, code === null ? m[2]! : `${code[1]} ${code[2]}`)
		}
		const byCode: Record<string, number> = {}
		for (const why of failed.values()) byCode[why] = (byCode[why] ?? 0) + 1
		const failedMigrations = new Set(chain.steps.filter(s => failed.has(s.line)).map(s => s.migration))
		const first = chain.steps.find(s => failed.has(s.line))
		console.log(
			JSON.stringify(
				{
					format: history.format,
					dialect: chain.dialect,
					granularity,
					orderFk: rest.includes("--order-fk"),
					migrations: history.migrations.length,
					downNotRead: history.skippedDown,
					steps: chain.steps.length,
					accepted: chain.steps.length - failed.size,
					migrationsFullyAccepted: history.migrations.length - failedMigrations.size,
					firstFailure: first === undefined ? null : `${first.name}: ${failed.get(first.line)}`,
					byCode: Object.fromEntries(Object.entries(byCode).sort((a, b) => b[1] - a[1])),
					errorsOutsideSteps: other,
					seconds,
					instantiations: /Instantiations:\s+(\d+)/.exec(tsc.stdout)?.[1],
					memoryK: /Memory used:\s+(\d+)K/.exec(tsc.stdout)?.[1],
					checkTime: /Check time:\s+([\d.]+)s/.exec(tsc.stdout)?.[1],
				},
				null,
				1,
			),
		)
	}
} catch (error) {
	console.error(`dbtyper import: ${(error as Error).message}`)
	process.exit(1)
}
