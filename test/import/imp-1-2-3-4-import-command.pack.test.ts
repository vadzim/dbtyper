// Checks IMP-1, IMP-2, IMP-3, IMP-4, RUN-20 (import entry point and bin) of #448; spec verification/migration-import.md.
// Skipped until implemented: rename to imp-1-2-3-4-import-command.test.ts (and import-test-utils.ts to import-test-utils.ts).
import assert from "node:assert/strict"
import { access, readFile, readdir } from "node:fs/promises"
import { join } from "node:path"
import { after, before, describe, it } from "node:test"

import { importMigrations } from "../../src/import/index.ts"
import { fixture, hashTree, moduleFiles, repoRoot, scratchProject, sh, writeSource } from "./import-test-utils.ts"

const exists = (p: string) =>
	access(p).then(
		() => true,
		() => false,
	)
let project: Awaited<ReturnType<typeof scratchProject>>
before(async () => {
	project = await scratchProject()
})
after(async () => {
	await project?.dispose()
})

describe("IMP-1 the command and the library function", () => {
	it("Check IMP-1: `npx dbtyper import prisma fixtures/prisma-postgres` -> exit 0, index.ts and one module per folder, report printed", async () => {
		const r = await sh(project.dir, `npx dbtyper import prisma ${fixture("prisma-postgres")}`)
		assert.equal(r.code, 0, r.stderr)
		assert.ok(await exists(join(project.dir, "db/dbtyper/index.ts")))
		const folders = (await readdir(fixture("prisma-postgres"), { withFileTypes: true })).filter(d =>
			d.isDirectory(),
		)
		assert.equal((await moduleFiles(join(project.dir, "db/dbtyper"))).length, folders.length)
		assert.match(r.stdout, /\S/, "the report is printed")
	})

	it("Check IMP-1: importMigrations({ format, source, out }) writes the same files as the command, prints nothing, returns the same counts", async () => {
		const viaCli = await sh(project.dir, `npx dbtyper import prisma ${fixture("prisma-postgres")} --out out-cli`)
		const written: string[] = []
		const realWrite = process.stdout.write.bind(process.stdout)
		process.stdout.write = ((chunk: string | Uint8Array) => (
			written.push(String(chunk)),
			true
		)) as typeof process.stdout.write
		let report
		try {
			report = await importMigrations({
				format: "prisma",
				source: fixture("prisma-postgres"),
				out: join(project.dir, "out-lib"),
			})
		} finally {
			process.stdout.write = realWrite
		}
		assert.deepEqual(written, [], "prints nothing")
		assert.deepEqual(await hashTree(join(project.dir, "out-lib")), await hashTree(join(project.dir, "out-cli")))
		// the counts in the printed report of the command (IMP-14: migrations read, typed steps, untyped steps, left-out statements)
		for (const n of [report.counts.read, report.counts.typed, report.counts.untyped, report.counts.leftOut])
			assert.ok(viaCli.stdout.includes(String(n)))
	})

	it('Check IMP-1: with provider = "mysql" the library throws the IMP-4 error and writes nothing', async () => {
		const source = await writeSource({
			"migration_lock.toml": 'provider = "mysql"\n',
			"20240101000000_init/migration.sql": "create table t (id int);\n",
		})
		const out = join(project.dir, "out-mysql")
		await assert.rejects(
			importMigrations({ format: "prisma", source, out }),
			/mysql[\s\S]*dbtyper supports postgres and sqlite/,
		)
		assert.equal(await exists(out), false)
	})
})

// GitHub runners refuse user namespaces (unshare: "write failed /proc/self/uid_map"): the network cut is then unavailable.
const cut = (await sh(repoRoot, "unshare -rn true")).code === 0

describe("IMP-2 no database, no network", () => {
	it(
		"Check IMP-2: with no network and no DATABASE_URL the output is the same",
		{ skip: cut ? false : "no user namespaces: network cut unavailable" },
		async () => {
			const withEnv = await sh(project.dir, `npx dbtyper import prisma ${fixture("prisma-postgres")} --out out-a`)
			const bare = await sh(
				project.dir,
				`env -u DATABASE_URL unshare -rn npx dbtyper import prisma ${fixture("prisma-postgres")} --out out-b`,
			)
			assert.equal(withEnv.code, 0)
			assert.equal(bare.code, 0, bare.stderr)
			assert.deepEqual(await hashTree(join(project.dir, "out-b")), await hashTree(join(project.dir, "out-a")))
		},
	)

	it("Check IMP-2: the code of the tool opens no socket (grep: no driver import)", async () => {
		const r = await sh(
			repoRoot,
			`grep -rnE "from \\"(postgres|better-sqlite3|pg|node:net|node:http|node:https|node:sqlite)\\"|dbtyper/(postgres|sqlite)|/postgres/|/sqlite/" src/import`,
		)
		assert.equal(r.code, 1, `no match expected, got:\n${r.stdout}`)
	})
})

describe("IMP-3 the source is never touched", () => {
	it("Check IMP-3: hash every file under the source before and after an import -> equal; git status shows changes only under --out", async () => {
		const source = fixture("prisma-postgres")
		const before = await hashTree(source)
		const r = await sh(project.dir, `npx dbtyper import prisma ${source} --out db/dbtyper-3`)
		assert.equal(r.code, 0, r.stderr)
		assert.deepEqual(await hashTree(source), before)
		const status = await sh(project.dir, "git status --porcelain --untracked-files=all")
		const changed = status.stdout
			.split("\n")
			.filter(Boolean)
			.map(l => l.slice(3))
		const outside = changed.filter(
			p => !p.startsWith("db/dbtyper-3/") && !/^out-/.test(p) && !p.startsWith("db/dbtyper/"),
		)
		assert.deepEqual(outside, [])
	})
})

describe("IMP-4 errors: one message, nothing written, exit 1", () => {
	const noOut = async (out: string) => assert.equal(await exists(out), false, "no --out folder")

	it('Check IMP-4: a Prisma history with provider = "mysql" -> exit 1, message names mysql and "dbtyper supports postgres and sqlite", no --out folder', async () => {
		const source = await writeSource({
			"migration_lock.toml": 'provider = "mysql"\n',
			"20240101000000_init/migration.sql": "create table t (id int);\n",
		})
		const r = await sh(project.dir, `npx dbtyper import prisma ${source} --out out-4a`)
		assert.equal(r.code, 1)
		assert.match(r.stdout + r.stderr, /mysql/)
		assert.match(r.stdout + r.stderr, /dbtyper supports postgres and sqlite/)
		await noOut(join(project.dir, "out-4a"))
	})

	it("Check IMP-4: flyway with V1__a.sql and V1__b.sql -> exit 1 naming both", async () => {
		const source = await writeSource({
			"V1__a.sql": "create table a (id int);\n",
			"V1__b.sql": "create table b (id int);\n",
		})
		const r = await sh(project.dir, `npx dbtyper import flyway ${source} --dialect postgres --out out-4b`)
		assert.equal(r.code, 1)
		assert.match(r.stdout + r.stderr, /V1__a\.sql/)
		assert.match(r.stdout + r.stderr, /V1__b\.sql/)
		await noOut(join(project.dir, "out-4b"))
	})

	it("Check IMP-4: sql without --dialect -> exit 1", async () => {
		const source = await writeSource({ "1_a.up.sql": "create table a (id int);\n" })
		const r = await sh(project.dir, `npx dbtyper import sql ${source} --out out-4c`)
		assert.equal(r.code, 1)
		await noOut(join(project.dir, "out-4c"))
	})

	it("Check IMP-4: a drizzle journal entry whose .sql file is missing -> exit 1 naming the file", async () => {
		const source = await writeSource({
			"meta/_journal.json": JSON.stringify({
				version: "7",
				dialect: "sqlite",
				entries: [{ idx: 0, version: "6", when: 1, tag: "0000_gone", breakpoints: true }],
			}),
		})
		const r = await sh(project.dir, `npx dbtyper import drizzle ${source} --out out-4d`)
		assert.equal(r.code, 1)
		assert.match(r.stdout + r.stderr, /0000_gone\.sql/)
		await noOut(join(project.dir, "out-4d"))
	})
})

describe("RUN-20 the import entry point and the bin", () => {
	it('Check RUN-20: `import { importMigrations } from "dbtyper/import"` type-checks in a project that depends on dbtyper, and `npx dbtyper import` there runs the import command (IMP-1)', async () => {
		const { writeFile } = await import("node:fs/promises")
		await writeFile(
			join(project.dir, "entry.ts"),
			`import { importMigrations } from "dbtyper/import"\nexport const f: typeof importMigrations = importMigrations\n`,
		)
		const tsc = await sh(project.dir, "npx tsc --noEmit")
		assert.equal(tsc.code, 0, tsc.stdout)
		const cmd = await sh(project.dir, `npx dbtyper import prisma ${fixture("prisma-postgres")} --out out-run20`)
		assert.equal(cmd.code, 0, cmd.stderr)
		assert.ok(await exists(join(project.dir, "out-run20/index.ts")))
		const pkg = JSON.parse(await readFile(join(repoRoot, "package.json"), "utf8")) as {
			bin?: Record<string, string>
			exports?: Record<string, unknown>
		}
		assert.ok(pkg.bin?.["dbtyper"])
		assert.ok(pkg.exports?.["./import"])
	})
})
