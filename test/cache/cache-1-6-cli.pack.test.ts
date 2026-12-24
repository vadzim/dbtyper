// Checks CACHE-1, CACHE-2, CACHE-3 (cli), CACHE-5, CACHE-6 (cli), ERR-32 and the `dbtyper cache` part of RUN-20 of #457
// (spec verification/schema-cache.md, errors.md, runtime.md); CACHE-3 (throwing chain module) and CACHE-7 of #461 (spec 31c2f13). Slow tier: each test installs the packed `dbtyper`
// into a scratch project (needs `npm run build` and the network, as scratchProject).
// The costs (CACHE-1 include variants, CACHE-4, LIM-20, LIM-21, TEST-22) are in test/bench/cache-budget.pack.test.ts.
import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { access, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { after, before, describe, it } from "node:test"

import {
	applyLine,
	cacheFile,
	dialects,
	fixtureProject,
	flat,
	hoverTypes,
	repoRoot,
	runCache,
	setMigrationSql,
	sh,
	tsc,
	useCache,
	type CacheProject,
	type DialectName,
} from "./cache-test-utils.ts"
import { scratchProject } from "../import/import-test-utils.ts"

const sha = async (file: string) =>
	createHash("sha256")
		.update(await readFile(file))
		.digest("hex")
const keysHeld = (cache: string, sql: string[]) => sql.filter(s => flat(cache).includes(flat(s))).length
const commitAll = (dir: string) =>
	sh(dir, "git add -A && git -c core.hooksPath=/dev/null -c user.email=a@b -c user.name=n commit -qm fixture")

describe("CACHE-2 the shipped cache", () => {
	it("Check CACHE-2: `npm pack` of dbtyper lists cache/index.d.ts, empty of declarations, and the shipped entry types reference it", async () => {
		const packed = await sh(repoRoot, "npm pack --dry-run --json --ignore-scripts")
		assert.equal(packed.code, 0, packed.stderr)
		const files = (JSON.parse(packed.stdout) as { files: { path: string }[] }[])[0]!.files.map(f => f.path)
		assert.ok(files.includes("cache/index.d.ts"), "cache/index.d.ts is in the package")
		const project = await scratchProject()
		try {
			const pkgDir = join(project.dir, "node_modules/dbtyper")
			const shipped = await readFile(join(pkgDir, "cache/index.d.ts"), "utf8")
			const code = shipped.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "")
			// no key, no type, no value: at most `export {}` and an empty `DbtyperSchemaCache` interface
			assert.doesNotMatch(code, /"[^"\n]+"\s*:/, "no cache entry")
			assert.doesNotMatch(
				code.replace(/interface\s+DbtyperSchemaCache\s*\{\s*\}/, ""),
				/\b(type|const|function|class|enum)\b/,
			)
			const pkg = JSON.parse(await readFile(join(pkgDir, "package.json"), "utf8")) as {
				exports: Record<string, { types: string }>
			}
			const entry = await readFile(join(pkgDir, pkg.exports["."]!.types), "utf8")
			assert.match(entry, /cache/, "the shipped entry types reference the cache file")
		} finally {
			await project?.dispose()
		}
	})

	it("Check CACHE-2: a fresh project with skipLibCheck false and no `dbtyper cache` run -> tsc --noEmit reports no error", async () => {
		const project = await scratchProject()
		try {
			await writeFile(
				join(project.dir, "tsconfig.json"),
				JSON.stringify({
					compilerOptions: {
						strict: true,
						module: "nodenext",
						noEmit: true,
						allowImportingTsExtensions: true,
						skipLibCheck: false,
						types: ["node"],
					},
					include: ["index.ts"],
				}),
			)
			await writeFile(
				join(project.dir, "index.ts"),
				`import { sqlMigrations } from "dbtyper"\nimport { betterSqlite3Driver } from "dbtyper/sqlite"\n` +
					`declare const sqlite: Parameters<typeof betterSqlite3Driver>[0]\n` +
					`export const db = sqlMigrations({ driver: betterSqlite3Driver(sqlite) }).apply("create table t (id integer not null)").database()\n`,
			)
			const r = await tsc(project.dir)
			assert.equal(r.code, 0, r.stdout)
		} finally {
			await project?.dispose()
		}
	})
})

for (const dialect of dialects) describeFixture(dialect)

function describeFixture(dialect: DialectName) {
	describe(`${dialect} fixture`, () => {
		let p: CacheProject
		before(async () => {
			p = await fixtureProject(dialect, { errorFile: true })
			assert.equal((await commitAll(p.dir)).code, 0)
		})
		after(async () => {
			await p.dispose()
		})

		it("Check CACHE-3 (cli): `dbtyper cache` exits 0, writes node_modules/dbtyper/cache/index.d.ts with a key for each of the 200 migrations' SQL, and `git status --porcelain` prints nothing", async () => {
			const r = await runCache(p.dir)
			assert.equal(r.code, 0, r.stdout + r.stderr)
			const cache = await readFile(cacheFile(p.dir), "utf8")
			assert.equal(keysHeld(cache, p.sql), p.sql.length)
			const status = await sh(p.dir, "git status --porcelain")
			assert.equal(status.stdout, "")
		})

		it("Check CACHE-1: the chain module, the queries and tsconfig.json are byte-identical with no cache and with a full cache", async () => {
			const files = ["tsconfig.json", "src/schema.ts", "src/report.ts", "src/crud.ts"]
			await useCache(p, "none")
			const before = await Promise.all(files.map(f => sha(join(p.dir, f))))
			await useCache(p, "current")
			assert.deepEqual(await Promise.all(files.map(f => sha(join(p.dir, f)))), before)
		})

		it("Check CACHE-5: every query gets the same hover type and each *.error.test-d.ts the same dbtyper error text with no cache, with the cache of this chain, and with a cache written before migration 150's SQL was edited", async () => {
			await useCache(p, "none")
			const hoverNone = await hoverTypes(p.dir)
			const errorsNone = (await tsc(p.dir)).stdout
			assert.match(errorsNone, /error \[dbtyper:\d{4}\]/, "the error file reports a dbtyper error")
			await useCache(p, "current")
			assert.deepEqual(await hoverTypes(p.dir), hoverNone)
			assert.equal((await tsc(p.dir)).stdout, errorsNone)
			// edit migration 150: the cache is now stale from step 150 on, the types are the same
			await setMigrationSql(p.dir, 150, `${p.sql[149]!.trimEnd()}\n\t-- edited`)
			assert.deepEqual(await hoverTypes(p.dir), hoverNone)
			assert.equal((await tsc(p.dir)).stdout, errorsNone)
			await setMigrationSql(p.dir, 150, p.sql[149]!)
		})

		it("Check CACHE-5: a cache written for the fixture, then migration 50 edited to `alter table no_such_table add column x integer` -> the apply line of migration 50 gets dbtyper:3203 `Table does not exist`, the same as with no cache; the stale entry is not used", async () => {
			await useCache(p, "current")
			await setMigrationSql(p.dir, 50, "alter table no_such_table add column x integer")
			const line = await applyLine(p.dir, 50)
			const stale = (await tsc(p.dir)).stdout
			await useCache(p, "none")
			const none = (await tsc(p.dir)).stdout
			for (const out of [stale, none])
				assert.match(
					out,
					new RegExp(
						`schema\\.ts\\(${line},\\d+\\): error TS\\d+:[\\s\\S]*?error \\[dbtyper:3203\\]: Table does not exist`,
					),
				)
			assert.equal(stale, none)
			await setMigrationSql(p.dir, 50, p.sql[49]!)
		})

		it("Check CACHE-5: a cache written for the fixture, then an ADD COLUMN spike_col integer added to migration 50 -> the query that selects spike_col is typed number | null, the same as with no cache", async () => {
			await writeFile(
				join(p.dir, "src/spike.ts"),
				`import { db } from "./schema.ts"\n\nexport const spikeRows = await db.query(\`select spike_col from users\`)\n`,
			)
			await useCache(p, "current")
			await setMigrationSql(
				p.dir,
				50,
				`${p.sql[49]!.trimEnd().replace(/;$/, "")};\n\talter table users add column spike_col integer`,
			)
			const stale = (await hoverTypes(p.dir, [["spike.ts", "spikeRows"]])).at(-1)!
			await useCache(p, "none")
			const none = (await hoverTypes(p.dir, [["spike.ts", "spikeRows"]])).at(-1)!
			assert.match(stale, /spike_col: number \| null/)
			assert.equal(stale, none)
			await setMigrationSql(p.dir, 50, p.sql[49]!)
			await rm(join(p.dir, "src/spike.ts"))
		})

		it("Check ERR-32: a chain whose migration is `alter table no_such_table add column x integer` -> tsc reports TS2769 on that apply argument, its last part containing `error [dbtyper:3203]: Table does not exist`; with no cache and with a full cache alike", async () => {
			await setMigrationSql(p.dir, 50, "alter table no_such_table add column x integer")
			const line = await applyLine(p.dir, 50)
			const message = /error \[dbtyper:3203\]: Table does not exist/
			const outputs: string[] = []
			await useCache(p, "none")
			outputs.push((await tsc(p.dir)).stdout)
			await runCache(p.dir) // a cache written for the broken chain itself (exit status not part of ERR-32)
			outputs.push((await tsc(p.dir)).stdout)
			for (const out of outputs) {
				const here = out.split("\n").filter(l => l.startsWith(`src/schema.ts(${line},`))
				assert.ok(
					here.some(l => l.includes("error TS2769")),
					`TS2769 on line ${line}: ${out.slice(0, 600)}`,
				)
				assert.match(out, message)
			}
			assert.equal(outputs[0], outputs[1], "no cache and a cache give the same error")
			await setMigrationSql(p.dir, 50, p.sql[49]!)
		})

		it("Check RUN-20: the `dbtyper` bin runs `dbtyper cache` and still `dbtyper import`", async () => {
			const cache = await sh(p.dir, "npx dbtyper cache")
			assert.equal(cache.code, 0, cache.stdout + cache.stderr)
			const help = await sh(p.dir, "npx dbtyper import --help")
			assert.notEqual(help.code, 127, "the bin finds dbtyper import")
			assert.doesNotMatch(help.stderr, /unknown command|not found/i)
		})
	})
}

describe("CACHE-3 (cli) a directory without tsconfig.json", () => {
	let p: CacheProject
	let empty: string
	before(async () => {
		p = await fixtureProject("sqlite")
		empty = await mkdtemp(join(tmpdir(), "dbtyper-cache-empty-"))
	})
	after(async () => {
		await rm(empty, { recursive: true, force: true })
		await p.dispose()
	})
	it("Check CACHE-3 (cli): `dbtyper cache` exits 1 with a message and writes no file", async () => {
		const r = await sh(empty, `${join(p.dir, "node_modules/.bin/dbtyper")} cache`)
		assert.equal(r.code, 1)
		assert.match(r.stdout + r.stderr, /tsconfig/i)
		assert.deepEqual(await readdir(empty), [])
		assert.equal(await readFile(cacheFile(p.dir), "utf8"), p.shipped, "the project's cache file is untouched")
	})
})

describe("CACHE-6 (cli) npm ci and prepare", () => {
	let p: CacheProject
	before(async () => {
		p = await fixtureProject("sqlite")
	})
	after(async () => {
		await p.dispose()
	})
	it("Check CACHE-6: after `npm ci` with no `prepare` the cache is the shipped empty file (CACHE-5 holds, only slower)", async () => {
		await useCache(p, "current")
		const ci = await sh(p.dir, "npm ci")
		assert.equal(ci.code, 0, ci.stdout + ci.stderr)
		assert.equal(await readFile(cacheFile(p.dir), "utf8"), p.shipped)
	})
	it('Check CACHE-6 (cli): in the fixture with "prepare": "dbtyper cache", `npm ci` -> node_modules/dbtyper/cache/index.d.ts holds the 200 keys again', async () => {
		const set = await sh(p.dir, `npm pkg set scripts.prepare="dbtyper cache" && npm install --package-lock-only`)
		assert.equal(set.code, 0, set.stdout + set.stderr)
		await rm(join(p.dir, "node_modules"), { recursive: true, force: true })
		const ci = await sh(p.dir, "npm ci")
		assert.equal(ci.code, 0, ci.stdout + ci.stderr)
		assert.equal(keysHeld(await readFile(cacheFile(p.dir), "utf8"), p.sql), p.sql.length)
		await access(join(p.dir, "package.json"))
	})
})

describe("CACHE-3 and CACHE-7 small projects", () => {
	let p: Awaited<ReturnType<typeof scratchProject>>
	let shipped = ""
	before(async () => {
		p = await scratchProject()
		shipped = await cached()
		await writeFile(
			join(p.dir, "tsconfig.json"),
			JSON.stringify({
				compilerOptions: {
					strict: true,
					module: "nodenext",
					noEmit: true,
					allowImportingTsExtensions: true,
					types: ["node"],
				},
				include: ["*.ts"],
			}),
		)
	})
	after(async () => {
		await p.dispose()
	})
	const cached = async () => readFile(cacheFile(p.dir), "utf8")
	const header =
		`import { jsonType, sqlMigrations } from "dbtyper"\nimport { postgresSqlDriver } from "dbtyper/postgres"\n` +
		`declare const sql: Parameters<typeof postgresSqlDriver>[0]\n`

	it("Check CACHE-3: `dbtyper cache` on a project whose chain module throws at import time (a top-level throw) still writes the cache and exits 0", async () => {
		const create = "create table thrown (id integer not null)"
		await writeFile(
			join(p.dir, "index.ts"),
			`${header}export const db = sqlMigrations({ driver: postgresSqlDriver(sql) }).apply("${create}").database()\n` +
				`throw new Error("the chain module must never be run")\n`,
		)
		const r = await runCache(p.dir)
		assert.equal(r.code, 0, r.stdout + r.stderr)
		assert.equal(keysHeld(await cached(), [create]), 1, "the chain is cached")
		await rm(join(p.dir, "index.ts"))
	})

	it("Check CACHE-7: a chain with jsonTypes gets no entry from `dbtyper cache` and types as without a cache; a plain chain in the same project is cached", async () => {
		const withJson = "create table docs (id integer not null, body jsonb not null)"
		const plain = "create table plain (id integer not null)"
		await writeFile(
			join(p.dir, "index.ts"),
			`${header}export const json = sqlMigrations({ driver: postgresSqlDriver(sql), jsonTypes: { "docs.body": jsonType<{ title: string }>() } })\n` +
				`\t.apply("${withJson}").database()\nexport const rows: never = await json.query("select body from docs")\n` +
				`export const plain = sqlMigrations({ driver: postgresSqlDriver(sql) }).apply("${plain}").database()\n`,
		)
		await writeFile(cacheFile(p.dir), shipped)
		const none = (await tsc(p.dir)).stdout
		assert.match(none, /title: string/, "the query types from jsonTypes")
		const r = await runCache(p.dir)
		assert.equal(r.code, 0, r.stdout + r.stderr)
		const cache = await cached()
		assert.equal(keysHeld(cache, [plain]), 1, "the plain chain is cached")
		assert.equal(keysHeld(cache, [withJson]), 0, "the jsonTypes chain has no entry")
		assert.equal((await tsc(p.dir)).stdout, none)
	})
})
