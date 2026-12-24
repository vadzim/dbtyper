// The schema-cache variants of bench:editor (LIM-20, LIM-21, TEST-22, #457): a copy of a dialect fixture with the cache
// `dbtyper cache` writes (`<dialect>, full cache`), and the hover path's instantiations with no cache, a full cache and a
// cache written before the last 5 migrations were added. The cache file sits in the fixture (its tsconfig includes it):
// the fixture imports dbtyper's src/, whose own cache file stays the shipped empty one.
import { spawnSync } from "node:child_process"
import { cp, readFile, rm, writeFile } from "node:fs/promises"
import { join } from "node:path"

import { writeSchemaCache } from "../src/cache/write-cache.ts"
import type { FixtureProject } from "../test/bench/editor-fixture.ts"

const CACHE_FILE = "schema-cache.d.ts"
const TAIL = 5

/** A copy of `project` (named `<dialect>, no cache`) with the cache of its whole chain. */
export async function fullCacheVariant(project: FixtureProject): Promise<FixtureProject> {
	const dir = `${project.dir}-cache`
	await rm(dir, { recursive: true, force: true })
	await cp(project.dir, dir, { recursive: true })
	await writeSchemaCache(dir, join(dir, CACHE_FILE))
	return {
		...project,
		name: project.name.replace(/no cache$/, "full cache"),
		dir,
		reportFile: join(dir, "report.ts"),
	}
}

/** `tsc --extendedDiagnostics --singleThreaded` instantiations of `files` of `dir` (and what they import). */
async function instantiations(tsExe: string, dir: string, files: string[]): Promise<number> {
	const config = join(dir, "tsconfig.cost.json")
	await writeFile(config, JSON.stringify({ extends: "./tsconfig.json", include: [], files }))
	const r = spawnSync(tsExe, ["-p", config, "--noEmit", "--extendedDiagnostics", "--singleThreaded"], {
		encoding: "utf8",
		maxBuffer: 64 * 1024 * 1024,
	})
	await rm(config)
	const n = Number(/^Instantiations:\s+(\d+)/m.exec(r.stdout)?.[1])
	if (r.status !== 0 || !Number.isFinite(n))
		throw new Error(`bench:editor: cost run failed in ${dir}:\n${r.stdout}${r.stderr}`.slice(0, 4000))
	return n
}

export type CacheCosts = { base: number; chain: number; none: number; full: number; tail: number; steps: number }

/**
 * The hover path (report.ts with the chain, and the cache) of the no-cache fixture `project` and of its full-cache copy
 * `cached`, and of `cached` with the cache of the chain without its last 5 migrations; `chain` is schema.ts with no
 * cache; `base` is a file that only imports dbtyper (its own src/, which the fixture checks too), subtracted from each.
 */
export async function cacheCosts(tsExe: string, project: FixtureProject, cached: FixtureProject): Promise<CacheCosts> {
	const schemaText = await readFile(join(project.dir, "schema.ts"), "utf8")
	const importLine = schemaText.split("\n")[0]!
	await writeFile(join(cached.dir, "base.ts"), `${importLine}\nexport const keep = sqlMigrations\n`)
	const base = await instantiations(tsExe, cached.dir, ["base.ts"])
	await rm(join(cached.dir, "base.ts"))
	const chain = (await instantiations(tsExe, project.dir, ["schema.ts"])) - base
	const none = (await instantiations(tsExe, project.dir, ["report.ts"])) - base
	const full = (await instantiations(tsExe, cached.dir, ["report.ts", CACHE_FILE])) - base
	// The cache of the chain cut before its last TAIL migrations, then the whole chain again.
	const names = Array.from({ length: TAIL }, (_, i) => `m${String(project.migrations - i).padStart(3, "0")}`)
	const cut = schemaText
		.split("\n")
		.filter(l => !names.some(n => l.includes(`.apply(${n})`) || l.includes(`sql as ${n} `)))
		.join("\n")
	// While `dbtyper cache` records, the chain ignores any cache, so the full one may stay in the project.
	const schemaFile = join(cached.dir, "schema.ts")
	await writeFile(schemaFile, cut)
	await writeSchemaCache(cached.dir, join(cached.dir, "tail-cache.d.ts"))
	await writeFile(schemaFile, schemaText)
	const tail = (await instantiations(tsExe, cached.dir, ["report.ts", "tail-cache.d.ts"])) - base
	await rm(join(cached.dir, "tail-cache.d.ts"))
	return { base, chain, none, full, tail, steps: project.migrations }
}
